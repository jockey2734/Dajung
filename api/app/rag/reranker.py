"""bge-reranker-v2-m3 on the GPU reranker service, with the CPU model as fallback (ADR-032).

GPU 리랭커 서비스의 bge-reranker-v2-m3, CPU 모델은 대체용 (ADR-032).

The service is llama.cpp's llama-server on the same 8 GB GPU as Ollama. It returns raw
logits; FlagReranker(normalize=True) returns their sigmoid, so server scores go through
the same sigmoid and the 0.2 / 0.5 answer lines keep their meaning. Pairs are cut the way
FlagReranker cuts them before they are sent.
서비스는 Ollama와 같은 8GB GPU의 llama.cpp llama-server다. 로짓을 그대로 주는데
FlagReranker(normalize=True)는 시그모이드를 주므로, 서버 점수도 같은 시그모이드를 거쳐
답변 기준선 0.2 / 0.5의 의미가 그대로다. 보내기 전에 FlagReranker와 같은 방식으로 자른다.
"""

from __future__ import annotations

import logging
import math
from typing import TYPE_CHECKING, Any

import httpx

from api.app.core.config import settings

if TYPE_CHECKING:
    from FlagEmbedding import FlagReranker

logger = logging.getLogger(__name__)

_RERANKER: FlagReranker | None = None
_TOKENIZER: Any = None

# Anything wrong with the service's reply: unreachable, an error status, not JSON, or a
# result list that does not cover every document.
# 서비스 응답의 모든 문제: 연결 불가, 오류 상태, JSON 아님, 문서를 다 덮지 않는 결과.
_SERVER_FAILURES = (httpx.HTTPError, ValueError, KeyError, TypeError)


def _get_reranker() -> FlagReranker:
    """Load the CPU reranker once, only when the service is off or failing.

    CPU 리랭커를 1회만 로드 — 서비스가 꺼져 있거나 실패할 때만.
    """
    from FlagEmbedding import FlagReranker

    global _RERANKER
    if _RERANKER is None:
        _RERANKER = FlagReranker(settings.rerank_model, use_fp16=False)
    return _RERANKER


def _get_tokenizer() -> Any:
    """The reranker's own tokenizer (a few MB), loaded once, to cut pairs before sending.

    리랭커 자신의 토크나이저(수 MB)를 1회만 로드 — 보내기 전에 쌍을 자르는 데 쓴다.
    """
    from transformers import AutoTokenizer

    global _TOKENIZER
    if _TOKENIZER is None:
        _TOKENIZER = AutoTokenizer.from_pretrained(settings.rerank_model)
    return _TOKENIZER


def _make_client(timeout_s: float) -> httpx.Client:
    """Blocking HTTP client for the service — tests swap in a MockTransport here.

    서비스용 동기 HTTP 클라이언트 — 테스트는 여기서 MockTransport로 바꾼다.
    """
    return httpx.Client(timeout=timeout_s)


def _sigmoid(logit: float) -> float:
    if logit >= 0:
        return 1.0 / (1.0 + math.exp(-logit))
    tail = math.exp(logit)
    return tail / (1.0 + tail)


def _cut_at(text: str, encoding: Any, sequence: int) -> str:
    """Text up to the last token of `sequence` that survived truncation.

    잘린 뒤 남은 `sequence`의 마지막 토큰까지의 문장.
    """
    ends = [
        end
        for (_, end), seq in zip(encoding["offset_mapping"], encoding.sequence_ids(), strict=True)
        if seq == sequence
    ]
    return text[: ends[-1]] if ends else ""


def _fit_pairs(query: str, documents: list[str]) -> tuple[str, list[str]]:
    """Cut the question and chunks the way FlagReranker does before scoring.

    점수 매기기 전 FlagReranker와 같은 방식으로 질문과 청크를 자른다.
    The question keeps at most 3/4 of rerank_max_tokens; each chunk is cut so the pair,
    special tokens included, fits rerank_max_tokens.
    질문은 rerank_max_tokens의 3/4까지, 청크는 특수 토큰 포함 쌍이 rerank_max_tokens에
    맞게 자른다.
    """
    tokenizer = _get_tokenizer()
    limit = settings.rerank_max_tokens
    query_limit = limit * 3 // 4
    encoded = tokenizer(
        query,
        add_special_tokens=False,
        truncation=True,
        max_length=query_limit,
        return_offsets_mapping=True,
    )
    if len(encoded["input_ids"]) >= query_limit:
        query = _cut_at(query, encoded, 0)
    fitted: list[str] = []
    for document in documents:
        pair = tokenizer(
            query,
            document,
            truncation="only_second",
            max_length=limit,
            return_offsets_mapping=True,
        )
        fitted.append(_cut_at(document, pair, 1) if len(pair["input_ids"]) >= limit else document)
    return query, fitted


def _server_scores(query: str, documents: list[str]) -> list[float]:
    """0-1 scores from the reranker service, in document order.

    리랭커 서비스의 0~1 점수, 문서 순서대로.
    """
    query, documents = _fit_pairs(query, documents)
    with _make_client(settings.rerank_timeout_s) as client:
        resp = client.post(
            f"{settings.rerank_url.rstrip('/')}/rerank",
            json={"query": query, "documents": documents},
        )
        resp.raise_for_status()
        results = resp.json()["results"]
    scores = {int(item["index"]): _sigmoid(float(item["relevance_score"])) for item in results}
    if len(results) != len(documents) or sorted(scores) != list(range(len(documents))):
        raise ValueError("the reranker service did not score every document once")
    return [scores[index] for index in range(len(documents))]


def _cpu_scores(query: str, documents: list[str]) -> list[float]:
    """0-1 scores from FlagReranker in this process (~45 s for 20 candidates).

    이 프로세스 안 FlagReranker의 0~1 점수 (후보 20개에 ~45초).
    """
    scores = _get_reranker().compute_score(
        [[query, document] for document in documents],
        normalize=True,
        max_length=settings.rerank_max_tokens,
    )
    if isinstance(scores, float):
        # Single pair returns a bare float.
        # 쌍이 하나면 float 하나가 온다.
        scores = [scores]
    return [float(score) for score in scores]


def _scores(query: str, documents: list[str]) -> list[float]:
    if settings.rerank_backend == "server":
        try:
            return _server_scores(query, documents)
        except _SERVER_FAILURES as exc:
            # Error type only: the question and chunks stay out of the logs.
            # 오류 종류만 남긴다 — 질문과 청크는 로그에 남기지 않는다.
            logger.warning(
                "reranker service failed (%s); scoring on the CPU instead", type(exc).__name__
            )
    return _cpu_scores(query, documents)


def rerank(query: str, candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Precision-sort candidate dicts; return top rerank_top_k with scores.

    후보 dict를 정밀 정렬해 상위 rerank_top_k를 점수와 함께 반환한다.
    Candidates are `{"payload": {...}, "score": float}` dicts (graph contract).
    후보는 `{"payload": {...}, "score": float}` dict다 (그래프 계약).
    """
    if not candidates:
        return []
    documents = [f"{c['payload']['context_header']}\n{c['payload']['text']}" for c in candidates]
    scores = _scores(query, documents)
    ranked = sorted(
        (
            {"payload": c["payload"], "rerank_score": score}
            for c, score in zip(candidates, scores, strict=True)
        ),
        key=lambda item: float(item["rerank_score"]),
        reverse=True,
    )
    return ranked[: settings.rerank_top_k]
