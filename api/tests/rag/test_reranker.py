"""Rerank on the GPU reranker service; the CPU model takes over whenever the service fails.

GPU 리랭커 서비스로 리랭크한다. 서비스가 실패하면 언제든 CPU 모델이 대신한다.
Every HTTP exchange goes through MockTransport; no model or tokenizer is loaded.
모든 HTTP 교환은 MockTransport를 거치고, 모델·토크나이저는 올리지 않는다.
"""

from __future__ import annotations

import json
import logging
import math
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from api.app.core.config import settings
from api.app.rag import reranker

Handler = Callable[[httpx.Request], httpx.Response]
# The autouse fixture swaps _fit_pairs out; the cut test needs the real one.
# autouse 픽스처가 _fit_pairs를 바꿔 두므로 자르기 테스트는 원래 함수를 쓴다.
_REAL_FIT_PAIRS = reranker._fit_pairs
# The autouse fixture also reads each chunk whole; the window tests need the real split.
# autouse 픽스처는 청크도 통째로 읽게 해 두므로 창 테스트는 원래 함수를 쓴다.
_REAL_WINDOWS = reranker._windows


def _candidate(name: str) -> dict[str, Any]:
    return {"payload": {"context_header": f"{name} 헤더", "text": f"{name} 본문"}, "score": 1.0}


def _logit(probability: float) -> float:
    return math.log(probability / (1 - probability))


def _results(*probabilities: float) -> dict[str, Any]:
    # The server sorts by score; the index ties each result back to its document.
    # 서버는 점수순으로 정렬해 돌려준다. index가 결과를 원래 문서에 잇는다.
    ranked = sorted(enumerate(probabilities), key=lambda item: -item[1])
    return {
        "results": [{"index": i, "relevance_score": _logit(p)} for i, p in ranked],
    }


@pytest.fixture(autouse=True)
def _server_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "rerank_backend", "server")
    monkeypatch.setattr(settings, "rerank_url", "http://reranker:8080/")
    monkeypatch.setattr(settings, "rerank_top_k", 2)
    # The real cut needs the HF tokenizer; these tests send text as it is.
    # 실제 자르기는 HF 토크나이저가 필요하다. 이 테스트들은 문장을 그대로 보낸다.
    monkeypatch.setattr(reranker, "_fit_pairs", lambda query, documents: (query, documents))
    monkeypatch.setattr(reranker, "_windows", lambda query, header, text: [f"{header}\n{text}"])

    def no_cpu(query: str, documents: list[str]) -> list[float]:
        raise AssertionError("the CPU reranker must not run")

    monkeypatch.setattr(reranker, "_cpu_scores", no_cpu)


def _install(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def wrapped(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(
        reranker,
        "_make_client",
        lambda timeout_s: httpx.Client(transport=httpx.MockTransport(wrapped)),
    )
    return seen


def _cpu(monkeypatch: pytest.MonkeyPatch, scores: list[float]) -> list[list[str]]:
    calls: list[list[str]] = []

    def fake(query: str, documents: list[str]) -> list[float]:
        calls.append(documents)
        return scores

    monkeypatch.setattr(reranker, "_cpu_scores", fake)
    return calls


def test_server_logits_become_the_cpu_models_0_to_1_scores(monkeypatch: pytest.MonkeyPatch) -> None:
    # llama.cpp returns raw logits; FlagReranker(normalize=True) returns their sigmoid, and
    # the 0.2 / 0.5 answer lines are on that 0-1 scale.
    # llama.cpp는 로짓을 그대로 주고 FlagReranker(normalize=True)는 시그모이드를 준다.
    # 답변 기준선 0.2 / 0.5는 0~1 척도다.
    seen = _install(monkeypatch, lambda request: httpx.Response(200, json=_results(0.3, 0.9, 0.1)))
    out = reranker.rerank("녹차 온도", [_candidate("a"), _candidate("b"), _candidate("c")])

    assert str(seen[0].url) == "http://reranker:8080/rerank"
    assert json.loads(seen[0].content) == {
        "query": "녹차 온도",
        "documents": ["a 헤더\na 본문", "b 헤더\nb 본문", "c 헤더\nc 본문"],
    }
    assert [item["payload"]["text"] for item in out] == ["b 본문", "a 본문"]
    assert [item["rerank_score"] for item in out] == pytest.approx([0.9, 0.3])


def test_a_hopeless_logit_scores_zero_without_overflowing(monkeypatch: pytest.MonkeyPatch) -> None:
    body = {"results": [{"index": 0, "relevance_score": -1000.0}]}
    _install(monkeypatch, lambda request: httpx.Response(200, json=body))
    out = reranker.rerank("q", [_candidate("a")])
    assert out[0]["rerank_score"] == pytest.approx(0.0)


@pytest.mark.parametrize(
    "handler",
    [
        pytest.param(lambda request: httpx.Response(503, json={"error": "loading"}), id="http-503"),
        pytest.param(lambda request: httpx.Response(200, text="not json"), id="not-json"),
        pytest.param(lambda request: httpx.Response(200, json={"oops": []}), id="no-results"),
        pytest.param(
            lambda request: httpx.Response(200, json=_results(0.9)), id="fewer-results-than-docs"
        ),
        pytest.param(
            lambda request: httpx.Response(
                200, json={"results": [{"index": 0, "relevance_score": 1.0}] * 2}
            ),
            id="duplicate-index",
        ),
    ],
)
def test_a_bad_server_reply_falls_back_to_the_cpu_model(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, handler: Handler
) -> None:
    _install(monkeypatch, handler)
    calls = _cpu(monkeypatch, [0.2, 0.7])
    with caplog.at_level(logging.WARNING, logger=reranker.__name__):
        out = reranker.rerank("녹차 온도", [_candidate("a"), _candidate("b")])

    assert calls == [["a 헤더\na 본문", "b 헤더\nb 본문"]]
    assert [item["rerank_score"] for item in out] == [0.7, 0.2]
    assert "CPU" in caplog.text
    # Logs carry the error type only, never the question or the chunk text.
    # 로그에는 오류 종류만 남기고 질문·청크 본문은 남기지 않는다.
    assert "녹차" not in caplog.text
    assert "본문" not in caplog.text


def test_an_unreachable_server_falls_back_to_the_cpu_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    _install(monkeypatch, refuse)
    _cpu(monkeypatch, [0.4])
    out = reranker.rerank("q", [_candidate("a")])
    assert out[0]["rerank_score"] == 0.4


def test_the_cpu_backend_never_calls_the_server(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "rerank_backend", "cpu")

    def no_server(timeout_s: float) -> httpx.Client:
        raise AssertionError("the reranker service must not be called")

    monkeypatch.setattr(reranker, "_make_client", no_server)
    calls = _cpu(monkeypatch, [0.6])
    out = reranker.rerank("q", [_candidate("a")])
    assert calls == [["a 헤더\na 본문"]]
    assert out[0]["rerank_score"] == 0.6


def test_no_candidates_means_no_call(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = _install(monkeypatch, lambda request: httpx.Response(500))
    assert reranker.rerank("q", []) == []
    assert seen == []


def test_the_client_uses_the_configured_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    with reranker._make_client(7.5) as client:
        assert client.timeout.read == 7.5


class _Encoding(dict[str, Any]):
    def __init__(self, ids: list[int], offsets: list[tuple[int, int]], sequences: list[int | None]):
        super().__init__(input_ids=ids, offset_mapping=offsets)
        self._sequences = sequences

    def sequence_ids(self) -> list[int | None]:
        return self._sequences


class _WordTokenizer:
    """Stand-in for the XLM-R tokenizer: one token per word, pair = <s> q </s></s> d </s>.

    XLM-R 토크나이저 대역: 단어 하나가 토큰 하나, 쌍 = <s> q </s></s> d </s>.
    """

    @staticmethod
    def _words(text: str) -> list[tuple[int, int]]:
        spans: list[tuple[int, int]] = []
        start = None
        for index, char in enumerate(text + " "):
            if char != " " and start is None:
                start = index
            elif char == " " and start is not None:
                spans.append((start, index))
                start = None
        return spans

    def __call__(
        self,
        text: str,
        text_pair: str | None = None,
        *,
        add_special_tokens: bool = True,
        truncation: bool | str = False,
        max_length: int | None = None,
        return_offsets_mapping: bool = False,
    ) -> _Encoding:
        first = self._words(text)
        if text_pair is None:
            assert not add_special_tokens and truncation is True and max_length is not None
            first = first[:max_length]
            return _Encoding([0] * len(first), first, [0] * len(first))
        assert truncation == "only_second" and max_length is not None
        second = self._words(text_pair)[: max(0, max_length - len(first) - 4)]
        offsets = [(0, 0), *first, (0, 0), (0, 0), *second, (0, 0)]
        sequences = [None, *[0] * len(first), None, None, *[1] * len(second), None]
        return _Encoding([0] * len(offsets), offsets, sequences)


def test_pairs_are_cut_the_way_the_cpu_model_cuts_them(monkeypatch: pytest.MonkeyPatch) -> None:
    # FlagReranker keeps at most 3/4 of max_length for the question and cuts the chunk so the
    # pair fits max_length; the server reads everything. Cut the same way, the two agree
    # within 0.007 on live data (2026-12-06); uncut, long chunks differed by up to 0.36.
    # FlagReranker는 질문을 max_length의 3/4까지만 두고 쌍이 max_length에 맞게 청크를
    # 자른다. 서버는 전부 읽는다. 같게 자르면 실데이터에서 0.007 이내로 같고(2026-12-06),
    # 안 자르면 긴 청크에서 최대 0.36까지 달랐다.
    monkeypatch.setattr(reranker, "_get_tokenizer", lambda: _WordTokenizer())
    monkeypatch.setattr(settings, "rerank_max_tokens", 28)
    query = " ".join(f"q{n}" for n in range(1, 23))
    long_doc = "d1 d2 d3 d4 d5 d6 d7"
    short_doc = "s1 s2"

    fitted_query, documents = _REAL_FIT_PAIRS(query, [long_doc, short_doc])

    # 3/4 of 28 = 21 question tokens; 28 - 21 - 4 specials = 3 chunk tokens.
    # 28의 3/4 = 질문 21토큰, 28 - 21 - 특수 토큰 4 = 청크 3토큰.
    assert fitted_query == " ".join(f"q{n}" for n in range(1, 22))
    assert documents == ["d1 d2 d3", "s1 s2"]


def _dated(name: str, semester: str | None) -> dict[str, Any]:
    candidate = _candidate(name)
    candidate["payload"]["semester"] = semester
    return candidate


@pytest.mark.parametrize(
    ("semesters", "scores", "added"),
    [
        # Live 2026-12-06 ("다정은 어떤 활동을 해?"): five old intro chunks filled the top
        # five, and the 2025-1 chunk with today's seminar time ranked 6th at 0.99.
        # 2026-12-06 실측("다정은 어떤 활동을 해?"): 옛 소개 청크 다섯이 상위 5를 채우고
        # 지금 세미나 시간이 적힌 2025-1 청크는 0.99로 6위였다.
        pytest.param(["2021", "2024", "2025-1"], [0.99, 0.98, 0.97], "c", id="newer-6th-joins"),
        pytest.param(["2021", "2024", "2025-1"], [0.99, 0.98, 0.4], None, id="not-confident"),
        pytest.param(["2025-1", "2024", "2024-2"], [0.99, 0.98, 0.97], None, id="not-newer"),
        pytest.param(["2025-1", "2024", None], [0.99, 0.98, 0.97], None, id="undated-never"),
        pytest.param([None, None, "2017"], [0.99, 0.98, 0.97], "c", id="top-all-undated"),
        # A year alone sorts before that year's terms: 2025 < 2025-1.
        # 연도만 있으면 그해 학기보다 앞이다: 2025 < 2025-1.
        pytest.param(["2025-1", "2021", "2025"], [0.99, 0.98, 0.97], None, id="year-before-term"),
        pytest.param(["2025", "2021", "2025-1"], [0.99, 0.98, 0.97], "c", id="term-after-year"),
    ],
)
def test_the_newest_relevant_source_joins_the_top_k(
    monkeypatch: pytest.MonkeyPatch,
    semesters: list[str | None],
    scores: list[float],
    added: str | None,
) -> None:
    monkeypatch.setattr(settings, "rerank_confident", 0.5)
    _install(monkeypatch, lambda request: httpx.Response(200, json=_results(*scores)))
    names = ["a", "b", "c"]
    out = reranker.rerank("q", [_dated(n, s) for n, s in zip(names, semesters, strict=True)])

    # rerank_top_k is 2 here: the best two stay in order, and at most one source joins
    # after them, so the top score and the answer lines are unchanged.
    # 여기서 rerank_top_k는 2: 최고 두 개가 순서대로 남고 그 뒤에 최대 하나가 붙는다.
    # 1위 점수와 답변 기준선은 그대로다.
    texts = [item["payload"]["text"] for item in out]
    assert texts[:2] == ["a 본문", "b 본문"]
    assert texts[2:] == ([f"{added} 본문"] if added else [])


def _words(prefix: str, count: int) -> str:
    return " ".join(f"{prefix}{n}" for n in range(1, count + 1))


@pytest.fixture
def _word_windows(monkeypatch: pytest.MonkeyPatch) -> None:
    # 20 tokens a pair: question 2 + specials 4 + header "h1 h2" 2 = room for 12 text tokens.
    # 쌍당 20토큰: 질문 2 + 특수 4 + 머리말 "h1 h2" 2 = 본문 12토큰 자리.
    monkeypatch.setattr(reranker, "_get_tokenizer", lambda: _WordTokenizer())
    monkeypatch.setattr(settings, "rerank_max_tokens", 20)
    monkeypatch.setattr(settings, "rerank_window_overlap_tokens", 4)
    monkeypatch.setattr(settings, "rerank_window_min_tokens", 6)
    monkeypatch.setattr(settings, "rerank_max_windows", 4)


@pytest.mark.usefixtures("_word_windows")
def test_a_chunk_that_fits_is_read_whole() -> None:
    text = _words("t", 12)
    assert _REAL_WINDOWS("q1 q2", "h1 h2", text) == [f"h1 h2\n{text}"]


@pytest.mark.usefixtures("_word_windows")
def test_a_long_chunk_is_read_in_overlapping_header_led_windows() -> None:
    # 28 tokens, room 12, overlap 4 -> stride 8: t1-t12, t9-t20, t17-t28.
    # 28토큰, 자리 12, 겹침 4 -> 보폭 8: t1-t12, t9-t20, t17-t28.
    windows = _REAL_WINDOWS("q1 q2", "h1 h2", _words("t", 28))

    assert windows == [
        "h1 h2\n" + " ".join(f"t{n}" for n in range(1, 13)),
        "h1 h2\n" + " ".join(f"t{n}" for n in range(9, 21)),
        "h1 h2\n" + " ".join(f"t{n}" for n in range(17, 29)),
    ]


@pytest.mark.usefixtures("_word_windows")
def test_windows_stop_at_the_configured_count(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "rerank_max_windows", 2)

    windows = _REAL_WINDOWS("q1 q2", "h1 h2", _words("t", 100))

    assert len(windows) == 2
    assert windows[1].endswith("t20")


@pytest.mark.usefixtures("_word_windows")
def test_no_room_beside_a_long_header_falls_back_to_one_cut(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Room 20 - 2 - 4 - 10 = 4 tokens, under the minimum of 6: one piece, cut later as before.
    # 자리 20 - 2 - 4 - 10 = 4토큰, 최소 6 미만: 한 조각으로 두고 예전처럼 나중에 자른다.
    header = _words("h", 10)
    text = _words("t", 30)

    assert _REAL_WINDOWS("q1 q2", header, text) == [f"{header}\n{text}"]


def test_a_chunk_keeps_its_best_windows_score(monkeypatch: pytest.MonkeyPatch) -> None:
    # The fridge rule sat at the end of a long chunk: only its second window matches.
    # 냉장고 규칙은 긴 청크 끝에 있었다: 두 번째 창만 맞는다.
    monkeypatch.setattr(
        reranker,
        "_windows",
        lambda query, header, text: (
            [f"{text} 앞"] if text == "b 본문" else [f"{text} 앞", f"{text} 끝"]
        ),
    )
    seen = _install(monkeypatch, lambda request: httpx.Response(200, json=_results(0.1, 0.9, 0.3)))

    ranked = reranker.rerank("냉장고", [_candidate("a"), _candidate("b")])

    assert json.loads(seen[0].content)["documents"] == ["a 본문 앞", "a 본문 끝", "b 본문 앞"]
    assert [item["payload"]["text"] for item in ranked] == ["a 본문", "b 본문"]
    assert [round(item["rerank_score"], 6) for item in ranked] == [0.9, 0.3]


def _filed(name: str, category: str) -> dict[str, Any]:
    candidate = _candidate(name)
    candidate["payload"]["category"] = category
    return candidate


@pytest.mark.parametrize(("minutes_first", "expected"), [(False, ["a", "b"]), (True, ["b", "c"])])
def test_minutes_go_first_only_when_asked(
    monkeypatch: pytest.MonkeyPatch, minutes_first: bool, expected: list[str]
) -> None:
    # Eval D-03 (2026-12-18): a process note outscored the minutes the question asked for.
    # Asked for, minutes lead (still by score among themselves); the rest follow.
    # 평가 D-03 (2026-12-18): 질문이 찾은 회의록보다 정리 노트가 높았다. 회의록을 찾으면
    # 회의록이 앞서고(회의록끼리는 점수순), 나머지가 뒤따른다.
    monkeypatch.setattr(settings, "rerank_confident", 0.99)
    _install(monkeypatch, lambda request: httpx.Response(200, json=_results(0.9, 0.05, 0.03)))
    candidates = [
        _filed("a", "운영/인수인계"),
        _filed("b", "운영/회의록"),
        _filed("c", "운영/회의록"),
    ]
    out = reranker.rerank("q", candidates, minutes_first=minutes_first)
    names = [item["payload"]["text"].removesuffix(" 본문") for item in out]
    assert names == expected
