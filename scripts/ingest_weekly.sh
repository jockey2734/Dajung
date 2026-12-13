#!/usr/bin/env bash
# Run the knowledge ingest only when data/ changed since the last weekly run.
# data/가 지난 주간 실행 뒤 바뀐 경우에만 지식 색인을 돌린다.
#
# Usage: scripts/ingest_weekly.sh   (cron, or by hand from any directory)
# 사용법: scripts/ingest_weekly.sh   (cron 또는 아무 디렉터리에서 직접 실행)
# Env: DAJUNG_REPO (default: this script's repo),
#      DAJUNG_INGEST_STAMP (default: $REPO/.ingest_weekly.stamp; outside data/ so writing it
#      does not move the data/ mtime and trigger itself next week)

set -euo pipefail

REPO="${DAJUNG_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
STAMP="${DAJUNG_INGEST_STAMP:-$REPO/.ingest_weekly.stamp}"
DATA="$REPO/data"

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
die() {
    log "FAILED: $*"
    exit 1
}

[[ -d "$DATA" ]] || die "$DATA not found"

# A missing stamp means the first run: index unconditionally.
# 표시 파일이 없으면 첫 실행이므로 무조건 색인한다.
if [[ -e "$STAMP" ]]; then
    # Hidden paths are excluded; directories count too, so a deletion moves the parent mtime.
    # 숨김 경로는 제외한다. 디렉터리도 보므로 파일을 지우면 부모 mtime이 바뀌어 잡힌다.
    changed="$(find "$DATA" -path '*/.*' -prune -o -newer "$STAMP" -print -quit)"
    if [[ -z "$changed" ]]; then
        log "no changes since $(date -r "$STAMP" '+%F %T'), skip"
        exit 0
    fi
fi

# The stamp records the start, so files changed during this run are caught next week.
# 도중에 바뀐 파일을 다음 주에 잡도록 시작 시각을 표시 파일에 쓴다.
START="$(date +%s)"
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT

log "ingest start"
set +e
docker compose --project-directory "$REPO" -f "$REPO/compose.yml" \
    exec -T api dajung ingest data </dev/null >"$OUT" 2>&1
code=$?
set -e
cat "$OUT"
[[ $code -eq 0 ]] || die "docker compose exec failed (exit $code)"

errors_line="$(grep -E '^errors: [0-9]+$' "$OUT" | tail -1 || true)"
[[ -n "$errors_line" ]] || die "could not read the ingest error count"
errors_count="${errors_line#errors: }"

# Error lines are indented two spaces and read "<file>: <error>".
# 오류 줄은 두 칸 들여쓰기이고 "<파일>: <오류>" 형식이다.
err_files="$(
    awk '
        /^errors: [0-9]+$/ { reading = 1; next }
        reading && /^  / {
            sub(/^  /, "")
            sub(/:.*/, "")
            print
            next
        }
        reading { reading = 0 }
    ' "$OUT"
)"

allowed_files() {
    case "$1" in
        hall_of_fame.yaml | timeline.yaml) return 0 ;;
    esac
    [[ "$1" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]
}

unexpected=()
parsed=0
while IFS= read -r file; do
    [[ -z "$file" ]] && continue
    parsed=$((parsed + 1))
    allowed_files "$file" || unexpected+=("$file")
done <<<"$err_files"

(( parsed == errors_count )) || die "parsed $parsed error lines but ingest reported $errors_count"
(( ${#unexpected[@]} == 0 )) || die "unexpected ingest errors: ${unexpected[*]}"

touch -d "@$START" "$STAMP"
chunks="$(sed -n 's/^upserted chunks: \([0-9][0-9]*\)$/\1/p' "$OUT" | tail -1)"
log "ok: upserted chunks: ${chunks:-?}, errors: $errors_count (known)"
