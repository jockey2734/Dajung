"""The 기상청 reading in answers: a line in small talk, one more material in web answers.

답 속의 기상청 관측값: 가벼운 말에는 한 줄, 웹 답에는 자료 하나.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

import pytest

from api.app.core.clock import KST
from api.app.core.weather import Precipitation, Weather
from api.app.graph.nodes import plain_generate as plain_mod
from api.app.graph.nodes import web_generate as web_mod
from api.app.graph.state import Route

READING = Weather(datetime(2027, 1, 2, 6, 0, tzinfo=KST), -9.8, 60, 1.0, Precipitation.NONE)
LINE = (
    "(지금 날씨, 기상청 관측, 성균관대 명륜 부근 06:00: 기온 -9.8도, 습도 60%, "
    "비·눈 없음, 바람 1m/s. 상대가 날씨나 마실 것을 말할 때만 쓴다.)"
)
PAGE = {
    "title": "카페쇼 공식 안내",
    "url": "https://a.example.com/1",
    "text": "서울 카페쇼는 11월에 코엑스에서 열린다.",
    "date": "",
    "read": True,
}
OBSERVED = {
    "kind": "web",
    "title": "기상청 초단기실황 (성균관대 명륜 부근, 06:00 관측)",
    "url": "https://www.weather.go.kr/w/index.do",
}


def _writer(monkeypatch: pytest.MonkeyPatch, module: Any, reply: str) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def complete(**kwargs: Any) -> str:
        calls.append(kwargs)
        return reply

    monkeypatch.setattr(module, "complete", complete)
    return calls


def test_small_talk_gets_the_reading_before_the_hint(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(plain_mod, "current_weather", lambda: READING)
    calls = _writer(monkeypatch, plain_mod, "따뜻한 차 어떠세요?")

    plain_mod.plain_generate_node({"query": "오늘 뭐 마실까?", "forced_route": None})

    # The hint stays last: this model follows the end of the message.
    # 힌트가 마지막이다: 이 모델은 메시지의 끝을 따른다.
    assert calls[0]["user_text"] == f"질문: 오늘 뭐 마실까?\n{LINE}\n{plain_mod.SMALL_TALK_HINT}"


def test_small_talk_without_a_reading_is_as_before(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(plain_mod, "current_weather", lambda: None)
    calls = _writer(monkeypatch, plain_mod, "반갑습니다.")
    plain_mod.plain_generate_node({"query": "안녕", "forced_route": None})
    assert calls[0]["user_text"] == f"질문: 안녕\n{plain_mod.SMALL_TALK_HINT}"


def test_the_plain_answer_button_does_not_ask_for_the_weather(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def no_weather() -> Weather:
        raise AssertionError("the weather must not be read")

    monkeypatch.setattr(plain_mod, "current_weather", no_weather)
    calls = _writer(monkeypatch, plain_mod, "녹차는 70~80도")
    plain_mod.plain_generate_node({"query": "녹차 온도", "forced_route": Route.CHAT})
    assert "지금 날씨" not in calls[0]["user_text"]


def _web_state() -> Any:
    return {
        "query": "오늘 날씨 어때?",
        "web_outcome": "found",
        "web_material": [PAGE],
        "answer_backend": "local",
        "user": {"id": "u-1", "role": "member"},
    }


def test_a_web_answer_reads_the_reading_as_the_last_material_and_can_cite_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(web_mod, "current_weather", lambda: READING)
    calls = _writer(monkeypatch, web_mod, "지금 기온은 영하 9.8도예요 [2].")

    out = web_mod.web_generate_node(_web_state())

    assert (
        "[2] 기상청 초단기실황 (성균관대 명륜 부근, 06:00 관측) "
        "(https://www.weather.go.kr/w/index.do, 2027-01-02)\n"
        "성균관대 명륜 부근의 지금 날씨: 기온 -9.8도, 습도 60%, 비·눈 없음, 바람 1m/s."
    ) in calls[0]["user_text"]
    assert calls[0]["user_text"].endswith(web_mod.WEB_ANSWER_HINT)
    assert out["answer"] == f"{web_mod.WEB_DISCLAIMER}\n지금 기온은 영하 9.8도예요."
    assert out["citations"] == [OBSERVED]


def test_a_web_answer_that_names_no_number_does_not_list_the_reading(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(web_mod, "current_weather", lambda: READING)
    _writer(monkeypatch, web_mod, "11월에 열려요.")
    out = web_mod.web_generate_node(_web_state())
    assert [c["url"] for c in out["citations"]] == ["https://a.example.com/1"]


def test_a_web_answer_without_a_reading_is_as_before(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(web_mod, "current_weather", lambda: None)
    calls = _writer(monkeypatch, web_mod, "11월에 열려요 [1].")
    out = web_mod.web_generate_node(_web_state())
    assert "기상청" not in calls[0]["user_text"]
    assert [c["url"] for c in out["citations"]] == ["https://a.example.com/1"]
