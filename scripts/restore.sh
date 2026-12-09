#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh, or rehearse the restore safely.
# scripts/backup.sh로 만든 백업을 복구하거나, 복구를 안전하게 리허설한다.
#
# Usage:
# 사용법:
#   scripts/restore.sh check [BACKUP]  rehearsal: restore into throwaway containers, compare counts
#   scripts/restore.sh check [BACKUP]  리허설: 일회용 컨테이너에 복구하고 개수를 비교한다
#   scripts/restore.sh live BACKUP     disaster restore into the running dajung stack (asks first)
#   scripts/restore.sh live BACKUP     재해 복구: 실행 중인 dajung 스택에 덮어쓴다 (먼저 확인)
# BACKUP is a folder like /mnt/storage/dajung-backups/2026-12-07_0200 (check: newest by default).
# BACKUP은 /mnt/storage/dajung-backups/2026-12-07_0200 같은 폴더 (check는 기본값이 최신).
#
# live mode expects postgres and qdrant running (`docker compose ... up -d` on a fresh host).
# live 모드는 postgres·qdrant가 실행 중이어야 한다 (새 호스트라면 먼저 `docker compose ... up -d`).

set -euo pipefail
umask 077

REPO="${DAJUNG_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
BACKUP_DIR="${DAJUNG_BACKUP_DIR:-/mnt/storage/dajung-backups}"
HELPER_IMAGE="${DAJUNG_RESTORE_HELPER_IMAGE:-dajung-api}"
LIVE_PROJECT="dajung"
# Fixed on purpose: check mode runs `down -v` on this project, so it must never be configurable.
# 일부러 고정: check 모드는 이 프로젝트에 `down -v`를 하므로 절대 바꿀 수 없어야 한다.
readonly CHECK_PROJECT="dajung-restorecheck"

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
die() {
    FAIL_REASON="$*"
    log "FAILED: $*"
    exit 1
}

compose() {
    local project="$1"
    shift
    docker compose -p "$project" --project-directory "$REPO" -f "$REPO/compose.yml" "$@"
}

# Qdrant has no published port, so a short-lived helper joins the project network.
# Qdrant는 포트를 열지 않으므로 잠깐 뜨는 헬퍼 컨테이너가 프로젝트 네트워크에 붙는다.
QDRANT_PY='
import sys, httpx
op, col = sys.argv[1], sys.argv[2]
with httpx.Client(base_url="http://qdrant:6333", timeout=600) as client:
    if op == "upload":
        with open(sys.argv[3], "rb") as f:
            r = client.post(
                f"/collections/{col}/snapshots/upload",
                params={"priority": "snapshot", "wait": "true"},
                files={"snapshot": f},
            )
        r.raise_for_status()
    r = client.post(f"/collections/{col}/points/count", json={"exact": True})
    r.raise_for_status()
    print(r.json()["result"]["count"])
'
qdrant_helper() {
    local project="$1"
    shift
    docker run --rm --network "${project}_backnet" --entrypoint python \
        -v "$BACKUP:/backup:ro" "$HELPER_IMAGE" -c "$QDRANT_PY" "$@"
}

# Exact row count of every user table, named the way pg_dump names them.
# 모든 사용자 테이블의 정확한 행 수. 이름은 pg_dump와 같은 형식.
ROWS_SQL="select quote_ident(schemaname) || '.' || quote_ident(tablename), \
(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', \
schemaname, tablename), false, true, '')))[1]::text \
from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1"

manifest() { sed -n "s/^$1: //p" "$BACKUP/MANIFEST"; }

# 1) The backup must be complete and match its MANIFEST checksums.
# 1) 백업이 온전하고 MANIFEST 체크섬과 일치해야 한다.
verify_backup() {
    [[ -f "$BACKUP/MANIFEST" && -f "$BACKUP/postgres.dump" ]] || die "$BACKUP is not a backup folder"
    local size sum name
    while read -r size sum name; do
        [[ "$(sha256sum "$BACKUP/$name" | cut -d' ' -f1)" == "$sum" ]] \
            || die "checksum mismatch: $name"
    done < <(grep -E '^[0-9]+ [0-9a-f]{64} ' "$BACKUP/MANIFEST")
    log "backup $(basename "$BACKUP") checksums ok"
}

restore_postgres() {
    local project="$1"
    compose "$project" exec -T postgres sh -c \
        'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --exit-on-error' \
        <"$BACKUP/postgres.dump"
    log "postgres restored"
}

restore_qdrant() {
    local project="$1" file col points
    for file in "$BACKUP"/qdrant-*.snapshot; do
        col="$(basename "$file" .snapshot)"
        col="${col#qdrant-}"
        points="$(qdrant_helper "$project" upload "$col" "/backup/$(basename "$file")")"
        log "qdrant $col restored ($points points)"
    done
}

# 2) Compare the restored data with the backup itself.
# 2) 복구된 데이터를 백업 자체와 비교한다.
verify_counts() {
    local project="$1" ok=1 col expected actual
    local want got
    # Row counts read from the dump's COPY blocks: no race with live writes during the backup.
    # 덤프의 COPY 블록에서 행 수를 센다: 백업 중 라이브 쓰기와 경쟁하지 않는다.
    want="$(compose "$project" exec -T postgres pg_restore --data-only -f - <"$BACKUP/postgres.dump" \
        | awk 'inside && $0 == "\\." {print t "|" n; inside = 0; next}
               inside {n++; next}
               /^COPY / {t = $2; n = 0; inside = 1}' | sort)"
    got="$(compose "$project" exec -T postgres sh -c \
        'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "$0"' "$ROWS_SQL" | sort)"
    if [[ "$want" == "$got" ]]; then
        log "postgres rows match ($(wc -l <<<"$got") tables)"
    else
        log "MISMATCH postgres rows (< dump, > restored):"
        diff <(echo "$want") <(echo "$got") || true
        ok=0
    fi

    expected="$(manifest alembic)"
    actual="$(compose "$project" exec -T postgres sh -c \
        'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select version_num from alembic_version"')"
    if [[ "$expected" == "$actual" ]]; then
        log "alembic $actual matches"
    else
        log "MISMATCH alembic: backup $expected, restored $actual"
        ok=0
    fi

    while read -r col expected; do
        actual="$(qdrant_helper "$project" count "$col")"
        if [[ "$expected" == "$actual" ]]; then
            log "qdrant $col points match ($actual)"
        else
            log "MISMATCH qdrant $col: backup $expected, restored $actual"
            ok=0
        fi
    done < <(manifest qdrant_points)

    expected="$(manifest data_files)"
    actual="$(find "$BACKUP/data" -type f | wc -l)"
    if [[ -z "$expected" || "$expected" == "$actual" ]]; then
        log "data files ok ($actual)"
    else
        log "MISMATCH data files: manifest $expected, folder $actual"
        ok=0
    fi
    (( ok ))
}

check_teardown() {
    compose "$CHECK_PROJECT" down -v --remove-orphans >/dev/null 2>&1 || true
}

# The one write check mode makes to the live stack: its result row in backup_runs, for the
# owner system tab. Values go in as psql variables; a failed insert only logs a warning.
# check 모드가 라이브 스택에 하는 유일한 쓰기: owner 시스템 탭용 backup_runs 결과 한 줄.
# 값은 psql 변수로 넘기고, 기록 실패는 경고만 남긴다.
RECORD_SQL="insert into backup_runs (kind, ok, backup_name, note) \
values ('restore_check', :'ok', :'name', nullif(:'note', ''))"
record_check() {
    printf '%s\n' "$RECORD_SQL" | compose "$LIVE_PROJECT" exec -T postgres sh -c \
        'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q -v ON_ERROR_STOP=1 -v ok="$1" -v name="$2" -v note="$3"' \
        sh "$1" "$(basename "$BACKUP")" "${2:-}" >/dev/null 2>&1 \
        || log "warning: could not record this check in backup_runs"
}

check_exit() {
    local code=$?
    check_teardown
    if [[ $code -eq 0 ]]; then
        record_check true
    else
        record_check false "${FAIL_REASON:-exit $code}"
    fi
}

run_check() {
    check_teardown
    log "starting throwaway postgres + qdrant ($CHECK_PROJECT)"
    local out
    out="$(compose "$CHECK_PROJECT" up -d --wait postgres qdrant 2>&1)" \
        || die "could not start $CHECK_PROJECT containers: $out"
    restore_postgres "$CHECK_PROJECT"
    restore_qdrant "$CHECK_PROJECT"
    if verify_counts "$CHECK_PROJECT"; then
        log "RESTORE CHECK OK: $(basename "$BACKUP")"
    else
        die "RESTORE CHECK found mismatches: $(basename "$BACKUP")"
    fi
}

run_live() {
    local svc answer
    for svc in postgres qdrant; do
        [[ -n "$(compose "$LIVE_PROJECT" ps -q --status running "$svc")" ]] \
            || die "$svc is not running in project $LIVE_PROJECT; start the stack first"
    done
    echo "This OVERWRITES the live database, the Qdrant collections and adds files to data/"
    echo "with backup $(basename "$BACKUP"). api and web stop during the restore."
    read -r -p "Type RESTORE to continue: " answer
    [[ "$answer" == "RESTORE" ]] || die "not confirmed"

    compose "$LIVE_PROJECT" stop api web
    trap '[[ $? -eq 0 ]] || log "api and web are still stopped: docker compose start api web"' EXIT
    restore_postgres "$LIVE_PROJECT"
    restore_qdrant "$LIVE_PROJECT"
    # Copy files back without deleting anything newer in data/.
    # data/에 있는 더 새로운 파일은 지우지 않고 백업 파일만 되돌린다.
    rsync -a "$BACKUP/data/" "$REPO/data/"
    if [[ ! -f "$REPO/.env" ]]; then
        cp "$BACKUP/env" "$REPO/.env"
        log ".env restored from backup"
    fi
    verify_counts "$LIVE_PROJECT" || log "WARNING: counts differ, see above"
    compose "$LIVE_PROJECT" start api web
    log "live restore done. If the code is newer than alembic $(manifest alembic), run:"
    log "  docker compose -f compose.yml -f compose.live.yml exec -T api alembic upgrade head"
}

mode="${1:-}"
BACKUP="${2:-}"
case "$mode" in
    check)
        if [[ -z "$BACKUP" ]]; then
            BACKUP="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??_????' \
                | sort | tail -1)"
            [[ -n "$BACKUP" ]] || die "no backups in $BACKUP_DIR"
        fi
        ;;
    live) [[ -n "$BACKUP" ]] || die "live mode needs an explicit BACKUP folder" ;;
    *) die "usage: $0 check [BACKUP] | live BACKUP" ;;
esac
BACKUP="$(cd "$BACKUP" && pwd)" || die "no such folder: $BACKUP"
if [[ "$mode" == check ]]; then
    # Set before verify_backup so a checksum failure is recorded too.
    # 체크섬 실패도 기록되도록 verify_backup 전에 건다.
    trap check_exit EXIT
    verify_backup
    run_check
else
    verify_backup
    run_live
fi
