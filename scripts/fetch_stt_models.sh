#!/usr/bin/env bash
# Fetch the speech-to-text service's model files (ADR-046) into models/stt/.
# 음성 인식 서비스의 모델 파일(ADR-046)을 models/stt/에 받는다.
#
# Files come from the TinyASR repository at the same commit stt/Cargo.toml pins, checked
# against the checksums taken on 2027-01-02, then unpacked (the engine reads .tzf unpacked).
# stt/Cargo.toml이 고정한 것과 같은 커밋의 TinyASR 저장소에서 받아 2027-01-02에 잰 체크섬으로
# 확인한 뒤 압축을 푼다 (엔진은 압축을 푼 .tzf를 읽는다).
#
# Usage (repository root): scripts/fetch_stt_models.sh
# 사용법 (저장소 루트): scripts/fetch_stt_models.sh
set -euo pipefail

COMMIT=82df8aaa266baacd80f54f80459028dd24e55b31
BASE="https://raw.githubusercontent.com/dkaraush/tinyasr/$COMMIT/models"
FILES=(
  "ko.tzf.gz 90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0"
  "en-ru-uk.tzf.gz 5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53"
  "silero_vad.onnx.gz 4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13"
)

cd "$(dirname "$0")/.."
out="$PWD/models/stt"
mkdir -p "$out"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

for entry in "${FILES[@]}"; do
  read -r name sum <<<"$entry"
  curl -fsSL --retry 3 -o "$tmp/$name" "$BASE/$name"
  echo "$sum  $tmp/$name" | sha256sum -c --quiet -
  # Write beside the old file, then rename: a running service keeps the file it loaded.
  # 옛 파일 옆에 쓰고 이름을 바꾼다: 실행 중인 서비스는 올린 파일을 그대로 쓴다.
  gunzip -c "$tmp/$name" >"$out/${name%.gz}.new"
  mv "$out/${name%.gz}.new" "$out/${name%.gz}"
  echo "ok ${name%.gz}"
done
