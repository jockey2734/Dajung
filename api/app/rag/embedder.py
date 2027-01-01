"""Embedding module for Dajung Ark RAG.

Dajung Ark RAG의 임베딩 모듈.
Wraps BGE-M3 to produce dense + sparse vectors for Qdrant hybrid search.
Qdrant 하이브리드 검색에 쓰는 dense + sparse 벡터를 BGE-M3로 생성한다.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Protocol

import numpy as np
from numpy.typing import NDArray

from api.app.core.config import settings
from api.app.core.logging import get_logger

log = get_logger(__name__)

# =============================================================================
# Embedding Model Selection — Dajung Ark   (조사 기준: 2026-05)
# -----------------------------------------------------------------------------
# 기본값(DEFAULT_MODEL)은 BAAI/bge-m3 로 진행한다.
# PoC(dev-process Day 4-5)에서 실제 동아리 자료로 후보들을 직접 비교한 뒤
# 최종 확정한다. 공개 벤치마크 점수는 시작점일 뿐, 본 도메인 데이터로
# 검색 정확도를 측정해 결정한다.
#
# [실험 후보 4분류]
#
# 1) 가장 성능 좋은 모델 — 한국어 검색 특화, 본 사양 구동 가능
#    nlpai-lab/KURE-v1
#    - 고려대 한국어 검색 특화 임베딩. BAAI/bge-m3 기반 fine-tune. 0.6B.
#    - 한국어 retrieval 벤치마크에서 다국어/상용 모델을 상회, 장문 검색 강점.
#    - VRAM 약 1.1GB(fp16). RTX 2070 SUPER에서 구동 가능 — BGE-M3 직접 대안.
#    - 동아리 문서가 사실상 100% 한국어이므로 PoC에서 가장 유력한 경쟁자.
#    - 동급 후보: upskyy/bge-m3-korean (bge-m3 한국어 fine-tune 변형).
#
# 2) 잘 돌아갈 모델 — 안정적 기본값, 본 사양에서 여유 구동  ★ 현재 기본값
#    BAAI/bge-m3
#    - 다국어 70+개 지원. dense + sparse + colbert 벡터 동시 산출.
#    - sparse 벡터를 Qdrant 하이브리드(BM25+Dense)에 그대로 투입 가능 —
#      별도 BM25 인덱서 없이 단일 모델로 하이브리드 검색 구성.
#    - 0.6B, VRAM 약 1.1GB(fp16). 한국어 성능도 다국어 모델 중 최상급.
#
# 3) 빠른 모델 — 저사양/저지연 우선, 정확도 일부 양보
#    jhgan/ko-sroberta-multitask (~110M)
#    또는 Qwen/Qwen3-Embedding-0.6B, intfloat/multilingual-e5-small
#    - 110M~600M. CPU에서도 빠름. 대량 인덱싱·실시간성 우선 시 유리.
#    - 단 한국어 검색 정확도는 KURE-v1 / BGE-M3 대비 눈에 띄게 낮음.
#    - 본 프로젝트는 월 ~100건 규모라 속도보다 정확도 우선 — 비권장.
#
# 4) 안 돌아갈 사양이지만 성능 최고 — 참고용 (2070 SUPER 8GB 불가)
#    Qwen/Qwen3-Embedding-8B    (MTEB v2 약 70.6, 8B 파라미터)
#    Microsoft Harrier-OSS-v1 27B (MTEB v2 약 74.3, 27B)
#    - fp16 기준 VRAM 16~54GB+ 필요. 본 서버로는 구동 불가.
#    - API 대안(로컬 불가, 품질 최상위): Google Gemini Embedding 2,
#      Cohere embed-v4, Voyage voyage-3-large.
#      단 임베딩 시 텍스트가 외부로 전송됨 → 동아리 내부 자료
#      프라이버시 원칙상 비권장. 자가호스팅 결정과도 상충.
#
# [결론] 1번(KURE-v1) vs 2번(BGE-M3) PoC 비교 → 우세한 쪽 확정.
#        한국어 단일 도메인이라 KURE-v1이 이길 가능성이 높지만,
#        BGE-M3의 sparse 벡터 하이브리드 이점도 함께 저울질한다.
#        (KURE-v1도 bge-m3 기반이라 sparse 산출 가능 — PoC에서 확인.)
# =============================================================================

DEFAULT_MODEL = "BAAI/bge-m3"

# Files of the model repo the ONNX path reads. `onnx/model.onnx` is the same fp32 weights
# as the torch checkpoint, exported by the model's authors.
# ONNX 경로가 읽는 모델 저장소 파일. `onnx/model.onnx`는 torch 체크포인트와 같은 fp32
# 가중치를 모델 저자가 내보낸 것이다.
_ONNX_FILES = ["onnx/*", "sparse_linear.pt", "*.json", "sentencepiece.bpe.model"]
_ONNX_OUTPUTS = ["token_embeddings", "sentence_embedding"]
# Longest input in tokens; the rest of a longer text is cut. FlagEmbedding's own default,
# which the torch path uses, so both paths cut at the same place.
# 입력의 최대 토큰 수. 더 긴 글은 뒤가 잘린다. torch 경로가 쓰는 FlagEmbedding 기본값과
# 같아서 두 경로가 같은 곳에서 자른다.
_MAX_TOKENS = 512


@dataclass
class EmbeddingResult:
    """Single text's dense + sparse representation.

    한 텍스트의 dense + sparse 표현.
    """

    dense: list[float]
    sparse: dict[int, float]  # token_id -> weight


class _Backend(Protocol):
    def encode(self, texts: list[str]) -> list[EmbeddingResult]: ...


class _OnnxBackend:
    """BGE-M3 through ONNX Runtime: one pass gives the dense vector and the sparse weights.

    ONNX Runtime으로 돌리는 BGE-M3: 한 번 돌려 dense 벡터와 sparse 가중치를 함께 낸다.
    Same weights and the same rules as the torch path, so the vectors match it (largest
    single-number difference 4.05e-06 over 78 live chunks, 2027-01-02) and the index needs
    no rebuild.
    torch 경로와 가중치도 규칙도 같아 벡터가 일치한다 (2027-01-02, 라이브 청크 78개에서
    가장 큰 숫자 차이 4.05e-06). 재색인이 필요 없다.
    """

    def __init__(
        self,
        tokenizer: Any,
        session: Any,
        weight: NDArray[np.float32],
        bias: float,
        unused: frozenset[int],
    ) -> None:
        self._tokenizer = tokenizer
        self._session = session
        self._weight = weight
        self._bias = bias
        self._unused = unused

    def encode(self, texts: list[str]) -> list[EmbeddingResult]:
        # One text per run. A batch pads every text to its longest one, which was slower:
        # 776.5ms per chunk for a whole document at once against 446.7ms one by one
        # (2027-01-02, 78 live chunks).
        # 한 번에 글 하나. 묶으면 가장 긴 글 길이에 맞춰 채우느라 더 느렸다: 문서를 한 번에
        # 넣으면 조각당 776.5ms, 하나씩이면 446.7ms (2027-01-02, 라이브 청크 78개).
        return [self._encode_one(text) for text in texts]

    def _encode_one(self, text: str) -> EmbeddingResult:
        token_ids: list[int] = self._tokenizer(text, truncation=True, max_length=_MAX_TOKENS)[
            "input_ids"
        ]
        input_ids = np.asarray([token_ids], dtype=np.int64)
        token_states, sentence = self._session.run(
            _ONNX_OUTPUTS,
            {"input_ids": input_ids, "attention_mask": np.ones_like(input_ids)},
        )
        dense = sentence[0] / np.linalg.norm(sentence[0])
        # One weight per token: relu(linear(hidden state)). A token that repeats keeps
        # its largest weight.
        # 토큰마다 가중치 하나: relu(linear(hidden state)). 여러 번 나온 토큰은 가장 큰
        # 가중치를 남긴다.
        weights = np.maximum(token_states[0] @ self._weight + self._bias, 0.0)
        sparse: dict[int, float] = {}
        for token_id, value in zip(token_ids, weights.tolist(), strict=True):
            if token_id not in self._unused and value > 0 and value > sparse.get(token_id, 0.0):
                sparse[token_id] = value
        return EmbeddingResult(dense=dense.tolist(), sparse=sparse)


class _TorchBackend:
    """BGE-M3 through FlagEmbedding and torch — the path before 2027-01-02, kept as the
    fallback.

    FlagEmbedding과 torch로 돌리는 BGE-M3 — 2027-01-02 이전의 경로. 대체 경로로 남긴다.
    """

    def __init__(self, model: Any) -> None:
        self._model = model

    def encode(self, texts: list[str]) -> list[EmbeddingResult]:
        out = self._model.encode(
            texts,
            return_dense=True,
            return_sparse=True,
            return_colbert_vecs=False,
        )
        results: list[EmbeddingResult] = []
        for dense, sparse in zip(out["dense_vecs"], out["lexical_weights"], strict=True):
            results.append(
                EmbeddingResult(
                    dense=dense.tolist(),
                    sparse={int(k): float(v) for k, v in sparse.items()},
                )
            )
        return results


def _load_onnx(model_name: str) -> _OnnxBackend:
    """Read the tokenizer, the ONNX graph and the sparse head from the model folder.

    모델 폴더에서 토크나이저, ONNX 그래프, sparse 머리를 읽는다.
    Raises when a file is missing or the graph is not the expected one; the caller then
    falls back to torch.
    파일이 없거나 그래프가 기대한 것과 다르면 예외를 낸다. 그러면 부른 쪽이 torch로 간다.
    """
    import onnxruntime as ort
    import torch
    from huggingface_hub import snapshot_download
    from transformers import AutoTokenizer

    folder = Path(model_name)
    if not folder.is_dir():
        folder = Path(snapshot_download(repo_id=model_name, allow_patterns=_ONNX_FILES))

    # The tokenizer FlagEmbedding loads, loaded the same way, because the index was built
    # with it. The repo's raw `tokenizer.json` is not the same thing: read on its own it
    # keeps a space token at the end of a text, and 429 of 1,143 live chunks came out with
    # different token ids (2027-01-02, transformers 5.17.0).
    # FlagEmbedding이 올리는 토크나이저를 같은 방법으로 올린다. 색인이 이것으로 만들어졌기
    # 때문이다. 저장소의 `tokenizer.json`을 그대로 읽으면 같지 않다: 글 끝의 공백 토큰이
    # 남아, 라이브 청크 1,143개 중 429개의 토큰 id가 달랐다 (2027-01-02, transformers
    # 5.17.0).
    tokenizer = AutoTokenizer.from_pretrained(str(folder))
    # Sparse weights are not kept for these tokens (the same four FlagEmbedding skips).
    # 이 토큰들은 sparse 가중치를 남기지 않는다 (FlagEmbedding이 건너뛰는 넷과 같다).
    unused = {
        token_id
        for token_id in (
            tokenizer.cls_token_id,
            tokenizer.eos_token_id,
            tokenizer.pad_token_id,
            tokenizer.unk_token_id,
        )
        if token_id is not None
    }

    options = ort.SessionOptions()
    if settings.embed_onnx_threads > 0:
        options.intra_op_num_threads = settings.embed_onnx_threads
    # CPU-only by design — the GPU is reserved for the local model and the reranker.
    # 설계상 CPU 전용 — GPU는 로컬 모델과 리랭커가 전담한다.
    session = ort.InferenceSession(
        str(folder / "onnx" / "model.onnx"), options, providers=["CPUExecutionProvider"]
    )
    outputs = {output.name for output in session.get_outputs()}
    if not set(_ONNX_OUTPUTS) <= outputs:
        raise ValueError(f"unexpected ONNX outputs: {sorted(outputs)}")

    # The sparse head is one linear layer (3.5 KB), stored as a torch file.
    # sparse 머리는 선형 층 하나(3.5KB)이고 torch 파일로 저장돼 있다.
    head = torch.load(folder / "sparse_linear.pt", map_location="cpu", weights_only=True)
    weight = head["weight"].numpy().reshape(-1).astype(np.float32)
    bias = float(head["bias"].numpy().reshape(-1)[0])
    return _OnnxBackend(tokenizer, session, weight, bias, frozenset(unused))


def _load_torch(model_name: str) -> _TorchBackend:
    from FlagEmbedding import BGEM3FlagModel

    # CPU-only by design — the GPU is reserved for the local model (ARCHITECTURE.md §7).
    # 설계상 CPU 전용 — GPU는 로컬 모델과 리랭커가 전담한다 (ARCHITECTURE.md §7).
    # fp16 is a GPU optimization; keep fp32 on CPU (decided 2026-07-02).
    # fp16은 GPU 최적화라 CPU에서는 fp32를 쓴다 (2026-07-02 확정).
    return _TorchBackend(BGEM3FlagModel(model_name, use_fp16=False, devices="cpu"))


@lru_cache(maxsize=1)
def _load_backend(model_name: str = DEFAULT_MODEL) -> _Backend:
    """Load the embedding model once and cache it.

    임베딩 모델을 한 번만 로드해 캐시한다.
    ONNX Runtime unless the setting says torch; torch too when the ONNX files cannot be
    loaded, so embedding keeps working.
    설정이 torch가 아니면 ONNX Runtime. ONNX 파일을 올리지 못할 때도 torch로 가서 임베딩이
    끊기지 않게 한다.
    """
    if settings.embed_backend == "onnx":
        try:
            return _load_onnx(model_name)
        except Exception as exc:
            log.warning("embedder_onnx_unavailable", error=f"{type(exc).__name__}: {exc}")
    return _load_torch(model_name)


class Embedder:
    """Encode text into dense + sparse vectors for Qdrant hybrid search.

    Qdrant 하이브리드 검색용 dense + sparse 벡터로 텍스트를 인코딩한다.
    """

    def __init__(self, model_name: str = DEFAULT_MODEL) -> None:
        self._backend = _load_backend(model_name)

    def encode(self, texts: list[str]) -> list[EmbeddingResult]:
        """Encode a batch of texts (ingest path).

        텍스트 배치를 인코딩한다 (인덱싱 경로).
        """
        return self._backend.encode(texts)

    def encode_query(self, query: str) -> EmbeddingResult:
        """Encode a single query (retrieval path).

        단일 쿼리를 인코딩한다 (검색 경로).
        """
        return self.encode([query])[0]
