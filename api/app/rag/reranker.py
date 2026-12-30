"""bge-reranker-v2-m3 on the GPU reranker service, with the CPU model as fallback (ADR-032).

GPU 리랭커 서비스의 bge-reranker-v2-m3, CPU 모델은 대체용 (ADR-032).

The service is llama.cpp's llama-server on the same 8 GB GPU as the local model. It returns raw
logits; FlagReranker(normalize=True) returns their sigmoid, so server scores go through
the same sigmoid and the 0.2 / 0.5 answer lines keep their meaning. Pairs are cut the way
FlagReranker cuts them before they are sent.
서비스는 로컬 모델과 같은 8GB GPU의 llama.cpp llama-server다. 로짓을 그대로 주는데
FlagReranker(normalize=True)는 시그모이드를 주므로, 서버 점수도 같은 시그모이드를 거쳐
답변 기준선 0.2 / 0.5의 의미가 그대로다. 보내기 전에 FlagReranker와 같은 방식으로 자른다.
"""

from __future__ import annotations

import logging
import math
import re
import unicodedata
from typing import TYPE_CHECKING, Any

import httpx

from api.app.core.config import settings
from api.app.ingest.metadata import MINUTES_CATEGORY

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


# XLM-R pair specials: <s> question </s></s> chunk </s>.
# XLM-R 쌍의 특수 토큰: <s> 질문 </s></s> 청크 </s>.
_PAIR_SPECIALS = 4


def _encode(text: str, max_length: int) -> Any:
    """The text's tokens (no specials), at most max_length, with character offsets.

    문장의 토큰(특수 토큰 없음), 최대 max_length개, 글자 위치 포함.
    """
    return _get_tokenizer()(
        text,
        add_special_tokens=False,
        truncation=True,
        max_length=max_length,
        return_offsets_mapping=True,
    )


def _windows(query: str, header: str, text: str) -> list[str]:
    """The chunk as the reranker should read it: whole if it fits, else header-led windows.

    리랭커가 읽을 청크: 들어가면 통째로, 아니면 머리말을 앞에 둔 창들로.
    Each window holds the context header and as much text as fits beside the question;
    windows overlap by rerank_window_overlap_tokens and stop at rerank_max_windows.
    창마다 맥락 머리말과, 질문 옆에 들어가는 만큼의 본문을 담는다. 창은
    rerank_window_overlap_tokens만큼 겹치고 rerank_max_windows개에서 멈춘다.
    """
    limit = settings.rerank_max_tokens
    head = f"{header}\n"
    whole = head + text
    question = len(_encode(query, limit * 3 // 4)["input_ids"])
    room = limit - question - _PAIR_SPECIALS - len(_encode(head, limit)["input_ids"])
    if room < settings.rerank_window_min_tokens:
        return [whole]
    stride = max(1, room - settings.rerank_window_overlap_tokens)
    needed = room + stride * (settings.rerank_max_windows - 1)
    encoded = _encode(text, needed + 1)
    offsets = encoded["offset_mapping"]
    if len(offsets) <= room:
        return [whole]
    windows: list[str] = []
    for start in range(0, len(offsets), stride):
        end = min(start + room, len(offsets))
        windows.append(head + text[offsets[start][0] : offsets[end - 1][1]])
        if end == len(offsets) or len(windows) == settings.rerank_max_windows:
            break
    return windows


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


_SEMESTER = re.compile(r"^(\d{4})(?:-(\d))?$")


def _semester_key(item: dict[str, Any]) -> tuple[int, int] | None:
    """Sortable semester: "2025-1" -> (2025, 1); a year alone sorts first, (2025, 0).

    정렬용 학기: "2025-1" -> (2025, 1). 연도만 있으면 그해 맨 앞 (2025, 0).
    """
    match = _SEMESTER.match(str(item["payload"].get("semester") or ""))
    return (int(match.group(1)), int(match.group(2) or 0)) if match else None


def _with_newest_source(ranked: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Top rerank_top_k, plus the newest confident source when none of them is as new.

    상위 rerank_top_k에, 그만큼 새 자료가 없으면 확신선 이상인 가장 최근 자료를 더한다.
    Yearly copies of the same document all score near 1.0, so old copies can fill the top
    and push out the one with today's value (live 2026-12-06: the seminar time). The answer
    rules then answer from the newest source and tell the old values as history.
    해마다 비슷한 문서들이 모두 1.0 가까이 나와 옛 판들이 상위를 채우고 지금 값이 적힌
    자료를 밀어낼 수 있다 (2026-12-06 실측: 세미나 시간). 답변 규칙이 최신 자료로 답하고
    옛 값은 이력으로 알린다.
    """
    top = ranked[: settings.rerank_top_k]
    dated = [key for key in map(_semester_key, top) if key is not None]
    newest_in_top = max(dated, default=None)
    pool = [
        item
        for item in ranked[settings.rerank_top_k :]
        if float(item["rerank_score"]) >= settings.rerank_confident
        and _semester_key(item) is not None
    ]
    # Ranked best first, so max() keeps the best-scored source of the newest semester.
    # 점수순으로 정렬돼 있어 max()는 가장 최근 학기 중 점수가 가장 높은 자료를 고른다.
    newest = max(pool, key=lambda item: _semester_key(item) or (0, 0), default=None)
    if newest is None:
        return top
    newest_key = _semester_key(newest)
    if newest_in_top is not None and newest_key is not None and newest_key <= newest_in_top:
        return top
    return [*top, newest]


def _with_curated_source(
    ranked: list[dict[str, Any]], chosen: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """The chosen sources, plus the best confident curated note when none was chosen.

    고른 자료에 정리 자료가 없으면, 확신선 이상인 가장 좋은 정리 자료 하나를 더한다.
    Curated notes (data/knowledge/) outrank raw files when sources disagree, so one
    should be in front of the model whenever it clearly fits; no score bonus, so a note
    that barely fits stays out (curated-priority spec, 2026-12-09).
    자료끼리 다르면 정리 자료가 원자료보다 앞서므로, 분명히 맞는 정리 자료는 늘 모델
    앞에 있어야 한다. 점수 보너스는 없어 겨우 맞는 노트는 들어오지 않는다 (정리 자료
    우선 설계, 2026-12-09).
    """
    if any(item["payload"].get("curated") for item in chosen):
        return chosen
    picked = {id(item) for item in chosen}
    best = next(
        (
            item
            for item in ranked
            if id(item) not in picked
            and item["payload"].get("curated")
            and float(item["rerank_score"]) >= settings.rerank_confident
        ),
        None,
    )
    return chosen if best is None else [*chosen, best]


def _without_replaced(ranked: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Drop the raw files that the best-ranked curated note says it replaces.

    1위 정리 노트가 대신한다고 적은 원자료를 뺀다.
    qwen3.5:9b mixed old bylaw conditions into the current refund rule even with the old
    chunks labelled and a closing rule against it; only leaving them out worked (live
    2026-12-23). The note must rank first and be confident, so a question about the old
    rules themselves, which ranks another source first, still gets the old files.
    qwen3.5:9b는 옛 청크에 표시를 달고 섞지 말라는 지침을 붙여도 옛 회칙 조건을 지금 환불
    기준에 섞었고, 아예 빼야만 고쳐졌다 (2026-12-23 실측). 노트가 1위이고 확신선 이상일
    때만 빼므로, 옛 규칙 자체를 물어 다른 자료가 1위인 질문은 옛 자료를 그대로 받는다.
    """
    if not ranked or float(ranked[0]["rerank_score"]) < settings.rerank_confident:
        return ranked
    first = ranked[0]["payload"]
    replaced = set(first.get("replaces") or []) if first.get("curated") else set()
    if not replaced:
        return ranked
    return [
        item
        for item in ranked
        if item["payload"].get("curated")
        or unicodedata.normalize("NFC", str(item["payload"].get("source_file", ""))) not in replaced
    ]


def rerank(
    query: str, candidates: list[dict[str, Any]], *, minutes_first: bool = False
) -> list[dict[str, Any]]:
    """Precision-sort candidate dicts; return the top rerank_top_k with scores.

    후보 dict를 정밀 정렬해 상위 rerank_top_k를 점수와 함께 반환한다.
    Candidates are `{"payload": {...}, "score": float}` dicts (graph contract). One more
    may follow the top: the newest confident source, if the top has nothing as new, then
    the best confident curated note, if none was chosen. With `minutes_first` (the
    question names the minutes, rag/minutes_question), minutes chunks go ahead of the
    rest, each group still by score, before the top is taken.
    후보는 `{"payload": {...}, "score": float}` dict다 (그래프 계약). 상위에 그만큼 새
    자료가 없으면 확신선 이상인 가장 최근 자료 하나가, 고른 자료에 정리 자료가 없으면
    확신선 이상인 가장 좋은 정리 자료 하나가 뒤에 붙을 수 있다. `minutes_first`(질문이
    회의록을 가리킴, rag/minutes_question)면 상위를 자르기 전에 회의록 청크를 앞에 둔다.
    각 묶음 안은 그대로 점수순이다.
    """
    if not candidates:
        return []
    # One call scores every window; each candidate keeps its best window.
    # 한 번의 호출로 모든 창을 매기고, 후보마다 가장 좋은 창의 점수를 쓴다.
    documents: list[str] = []
    owners: list[int] = []
    for index, c in enumerate(candidates):
        for window in _windows(query, c["payload"]["context_header"], c["payload"]["text"]):
            documents.append(window)
            owners.append(index)
    best = [0.0] * len(candidates)
    for owner, score in zip(owners, _scores(query, documents), strict=True):
        best[owner] = max(best[owner], float(score))
    ranked = sorted(
        (
            {"payload": c["payload"], "rerank_score": score}
            for c, score in zip(candidates, best, strict=True)
        ),
        key=lambda item: float(item["rerank_score"]),
        reverse=True,
    )
    # Before the seats below, so a replaced file cannot come back as the newest source.
    # 아래 자리 배정보다 먼저: 뺀 파일이 가장 최근 자료로 되돌아오지 않는다.
    ranked = _without_replaced(ranked)
    if minutes_first:
        ranked = _minutes_ahead(ranked)
    return _with_curated_source(ranked, _with_newest_source(ranked))


def _minutes_ahead(ranked: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Minutes chunks first, then the rest; each group keeps its score order.

    회의록 청크를 먼저, 나머지를 뒤에. 각 묶음은 점수순을 지킨다.
    """
    minutes = [item for item in ranked if item["payload"].get("category") == MINUTES_CATEGORY]
    rest = [item for item in ranked if item["payload"].get("category") != MINUTES_CATEGORY]
    return [*minutes, *rest]
