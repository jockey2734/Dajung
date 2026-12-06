#!/usr/bin/env bash
# Build the GPU reranker service's model file from the official BAAI weights (ADR-032).
# GPU 리랭커 서비스의 모델 파일을 공식 BAAI 가중치로 만든다 (ADR-032).
#
# The converter comes from the same llama.cpp commit as the pinned server image and runs
# on the api image's Python 3.12 (the llama.cpp "full" image's Python 3.14 + protobuf
# crashes on import). The weights are the revision the api's CPU reranker already uses,
# read from the api's Hugging Face cache. Same inputs, same file: the expected checksum
# below was reproduced on 2026-12-06.
# 변환기는 고정한 서버 이미지와 같은 llama.cpp 커밋에서 가져와 api 이미지의 Python
# 3.12로 실행한다 (llama.cpp "full" 이미지의 Python 3.14 + protobuf는 import에서 죽는다).
# 가중치는 api의 CPU 리랭커가 이미 쓰는 리비전이며 api의 Hugging Face 캐시에서 읽는다.
# 입력이 같으면 파일도 같다: 아래 체크섬을 2026-12-06에 재현했다.
#
# Usage (repository root, stack up): scripts/build_reranker_gguf.sh
# 사용법 (저장소 루트, 스택 실행 중): scripts/build_reranker_gguf.sh
set -euo pipefail

LLAMA_CPP_COMMIT=a105b192467c08611c1a00aec4f322bb947275ee
MODEL_REVISION=953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e
EXPECTED_SHA256=a525387ce1faf3d7a31f60120f064d0f53e994304f5da36cfa56cbc0b4607ff7
NAME=bge-reranker-v2-m3-q8_0.gguf

cd "$(dirname "$0")/.."
out_dir="$PWD/models/reranker"
mkdir -p "$out_dir"
tools=$(mktemp -d)
trap 'rm -rf "$tools"' EXIT

git -C "$tools" init -q
git -C "$tools" remote add origin https://github.com/ggml-org/llama.cpp
git -C "$tools" fetch -q --depth 1 origin "$LLAMA_CPP_COMMIT"
git -C "$tools" checkout -q FETCH_HEAD -- convert_hf_to_gguf.py gguf-py conversion

# Write beside the old file, then rename: a running server keeps the file it mapped.
# 옛 파일 옆에 쓰고 이름을 바꾼다: 실행 중인 서버는 매핑한 파일을 그대로 쓴다.
docker compose run --rm --no-deps -T --entrypoint sh \
  -v "$tools:/tools:ro" -v "$out_dir:/out" \
  -e MODEL_REVISION="$MODEL_REVISION" -e NAME="$NAME" \
  api -c '
    set -e
    snapshot=$(python -c "import os; from huggingface_hub import snapshot_download; print(snapshot_download(\"BAAI/bge-reranker-v2-m3\", revision=os.environ[\"MODEL_REVISION\"]))")
    PYTHONPATH=/tools/gguf-py python /tools/convert_hf_to_gguf.py "$snapshot" \
      --outtype q8_0 --outfile "/out/$NAME.tmp" >/tmp/convert.log 2>&1 \
      || { tail -20 /tmp/convert.log >&2; exit 1; }
    mv "/out/$NAME.tmp" "/out/$NAME"
  '

actual=$(sha256sum "$out_dir/$NAME" | cut -d" " -f1)
if [ "$actual" != "$EXPECTED_SHA256" ]; then
  echo "checksum mismatch for $NAME: $actual (expected $EXPECTED_SHA256)" >&2
  exit 1
fi
echo "built models/reranker/$NAME ($actual)"
