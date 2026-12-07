#!/usr/bin/env bash
# Back up Dajung's live data to the backup disk, one dated folder per run.
# Dajung 라이브 데이터를 백업 디스크에 실행마다 날짜 폴더 하나로 백업한다.
#
# Folder contents:
# 폴더 내용:
#   postgres.dump                 pg_dump custom format (accounts, chats, memory)
#   postgres.dump                 pg_dump 커스텀 형식 (계정·채팅·메모리)
#   qdrant-<collection>.snapshot  Qdrant collection snapshot
#   qdrant-<collection>.snapshot  Qdrant 컬렉션 스냅샷
#   data/                         source documents and uploads; unchanged files are hard links
#   data/                         원본 자료·업로드; 바뀌지 않은 파일은 하드 링크
#   env                           copy of .env (secrets)
#   env                           .env 사본 (시크릿)
#   MANIFEST                      git commit, alembic revision, sizes, sha256
#   MANIFEST                      git 커밋·alembic 리비전·크기·sha256
#
# Usage: scripts/backup.sh   (cron, or by hand from any directory)
# 사용법: scripts/backup.sh   (cron 또는 아무 디렉터리에서 직접 실행)
# Env: DAJUNG_REPO (default: this script's repo), DAJUNG_BACKUP_DIR,
#      DAJUNG_BACKUP_KEEP (default 7), DAJUNG_BACKUP_MIN_FREE_GB (default 5)

set -euo pipefail
# Backups hold password hashes, chats and secrets: owner-only files.
# 백업에는 비밀번호 해시·채팅·시크릿이 들어 있으므로 소유자 전용으로 만든다.
umask 077

REPO="${DAJUNG_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
BACKUP_DIR="${DAJUNG_BACKUP_DIR:-/mnt/storage/dajung-backups}"
KEEP="${DAJUNG_BACKUP_KEEP:-7}"
MIN_FREE_GB="${DAJUNG_BACKUP_MIN_FREE_GB:-5}"
STAMP="$(date +%F_%H%M)"
WORK="$BACKUP_DIR/.partial-$STAMP"
FINAL="$BACKUP_DIR/$STAMP"

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
die() {
    FAIL_REASON="$*"
    log "FAILED: $*"
    exit 1
}

# Only exec/cp into running containers; compose.yml alone is enough and never changes the stack.
# 실행 중인 컨테이너에 exec/cp만 하므로 compose.yml 하나로 충분하고 스택을 바꾸지 않는다.
compose() { docker compose --project-directory "$REPO" -f "$REPO/compose.yml" "$@"; }

# Qdrant is only reachable on the internal network, so call its API from the api container.
# Qdrant는 내부 네트워크에서만 닿으므로 api 컨테이너 안에서 API를 호출한다.
QDRANT_PY='
import os, sys, httpx
key = os.environ.get("DAJUNG_QDRANT_API_KEY") or ""
headers = {"api-key": key} if key else {}
base = os.environ["DAJUNG_QDRANT_URL"].rstrip("/")
op = sys.argv[1]
with httpx.Client(base_url=base, headers=headers, timeout=600) as client:
    if op == "list":
        r = client.get("/collections")
        r.raise_for_status()
        for col in r.json()["result"]["collections"]:
            print(col["name"])
    elif op == "create":
        r = client.post(f"/collections/{sys.argv[2]}/snapshots", params={"wait": "true"})
        r.raise_for_status()
        print(r.json()["result"]["name"])
    elif op == "count":
        r = client.post(f"/collections/{sys.argv[2]}/points/count", json={"exact": True})
        r.raise_for_status()
        print(r.json()["result"]["count"])
    elif op == "delete":
        r = client.delete(f"/collections/{sys.argv[2]}/snapshots/{sys.argv[3]}")
        r.raise_for_status()
'
qdrant_api() { compose exec -T api python -c "$QDRANT_PY" "$@"; }

# Record the run in backup_runs for the owner system tab. Values go in as psql variables,
# never pasted into the SQL. A failed insert only logs a warning.
# owner 시스템 탭용으로 backup_runs에 기록한다. 값은 SQL에 붙이지 않고 psql 변수로 넘긴다.
# 기록 실패는 경고만 남긴다.
RECORD_SQL="insert into backup_runs (kind, ok, backup_name, note) \
values ('backup', :'ok', :'name', nullif(:'note', ''))"
record_run() {
    printf '%s\n' "$RECORD_SQL" | compose exec -T postgres sh -c \
        'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q -v ON_ERROR_STOP=1 -v ok="$1" -v name="$2" -v note="$3"' \
        sh "$1" "$STAMP" "${2:-}" >/dev/null 2>&1 \
        || log "warning: could not record this run in backup_runs"
}

cleanup() {
    local code=$?
    if [[ $code -ne 0 ]]; then
        rm -rf "$WORK"
        log "FAILED (exit $code); partial folder removed"
        # A run blocked by another running backup is not a failure; that run records itself.
        # 다른 백업이 실행 중이라 막힌 경우는 실패가 아니다. 그 실행이 스스로 기록한다.
        [[ -n "${SKIP_RECORD:-}" ]] || record_run false "${FAIL_REASON:-exit $code}"
    fi
}
trap cleanup EXIT

mkdir -p "$BACKUP_DIR"
# The backup disk is world-writable, so refuse a folder someone else created.
# 백업 디스크는 누구나 쓸 수 있으므로 다른 사용자가 만든 폴더는 거부한다.
[[ -O "$BACKUP_DIR" ]] || die "$BACKUP_DIR is not owned by $(id -un)"
chmod 700 "$BACKUP_DIR"

exec 9>"$BACKUP_DIR/.lock"
flock -n 9 || { SKIP_RECORD=1; die "another backup is running"; }

free_gb=$(( $(df --output=avail -k "$BACKUP_DIR" | tail -1) / 1024 / 1024 ))
(( free_gb >= MIN_FREE_GB )) || die "only ${free_gb}GB free on $BACKUP_DIR (need $MIN_FREE_GB)"
[[ -e "$FINAL" ]] && die "$FINAL already exists"

mkdir "$WORK"
log "backup start -> $FINAL"

# 1) Postgres: consistent dump of the live database, then check that pg_restore can read it.
# 1) Postgres: 라이브 DB의 일관된 덤프를 뜬 뒤 pg_restore가 읽을 수 있는지 확인한다.
compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
    >"$WORK/postgres.dump"
compose exec -T postgres pg_restore --list <"$WORK/postgres.dump" >/dev/null
alembic_rev="$(compose exec -T postgres sh -c \
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select version_num from alembic_version"')"
log "postgres ok ($(du -h "$WORK/postgres.dump" | cut -f1), alembic $alembic_rev)"

# 2) Qdrant: snapshot each collection, copy it out, delete it from the container.
# 2) Qdrant: 컬렉션마다 스냅샷을 만들어 밖으로 복사하고 컨테이너에서 지운다.
mapfile -t collections < <(qdrant_api list)
(( ${#collections[@]} > 0 )) || die "no Qdrant collections found"
declare -A points
for col in "${collections[@]}"; do
    snap="$(qdrant_api create "$col")"
    # Count right after the snapshot; restore.sh checks the restored collection against it.
    # 스냅샷 직후 개수를 센다. restore.sh가 복구된 컬렉션을 이 값과 비교한다.
    points[$col]="$(qdrant_api count "$col")"
    if ! cp_out="$(compose cp "qdrant:/qdrant/snapshots/$col/$snap" \
        "$WORK/qdrant-$col.snapshot" 2>&1)"; then
        qdrant_api delete "$col" "$snap" || true
        die "could not copy snapshot $snap: $cp_out"
    fi
    qdrant_api delete "$col" "$snap"
    [[ -s "$WORK/qdrant-$col.snapshot" ]] || die "empty snapshot for $col"
    log "qdrant $col ok ($(du -h "$WORK/qdrant-$col.snapshot" | cut -f1), ${points[$col]} points)"
done

# 3) data/: hard-link files that did not change since the newest complete backup.
# 3) data/: 가장 최근 완료 백업 이후 안 바뀐 파일은 하드 링크로 둔다.
prev="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??_????' | sort | tail -1)"
link_args=()
[[ -n "$prev" && -d "$prev/data" ]] && link_args=(--link-dest="$prev/data")
rsync -a "${link_args[@]}" "$REPO/data/" "$WORK/data/"
data_files="$(find "$WORK/data" -type f | wc -l)"
log "data ok ($data_files files${prev:+, linked to $(basename "$prev")})"

# 4) .env and manifest.
# 4) .env와 매니페스트.
cp "$REPO/.env" "$WORK/env"
{
    echo "created: $(date --iso-8601=seconds)"
    echo "git: $(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    echo "alembic: $alembic_rev"
    echo "collections: ${collections[*]}"
    for col in "${collections[@]}"; do echo "qdrant_points: $col ${points[$col]}"; done
    echo "data_files: $data_files"
    (cd "$WORK" && for f in postgres.dump qdrant-*.snapshot; do
        printf '%s %s %s\n' "$(stat -c %s "$f")" "$(sha256sum "$f" | cut -d' ' -f1)" "$f"
    done)
} >"$WORK/MANIFEST"

mv "$WORK" "$FINAL"
log "backup done -> $FINAL ($(du -sh "$FINAL" | cut -f1))"

# 5) Keep the newest $KEEP complete backups; only runs after a successful backup.
# 5) 최근 완료 백업 $KEEP개만 남긴다. 백업이 성공한 뒤에만 실행된다.
mapfile -t old < <(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??_????' \
    | sort | head -n "-$KEEP")
for dir in "${old[@]}"; do
    rm -rf "$dir"
    log "rotated out $(basename "$dir")"
done

record_run true
