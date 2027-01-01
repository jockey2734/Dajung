"""The minutes draft with a fake model, over synthetic memos (ADR-048).

가짜 모델과 합성 메모로 보는 회의록 초안 (ADR-048).
"""

from __future__ import annotations

import asyncio
import json
from datetime import date, datetime, timedelta
from typing import Any

import pytest

from api.app.core.config import settings
from api.app.jobs import minutes_draft
from api.app.llm import local_llm
from api.app.minutes.draft import DraftError, due_date, line_mark, memo_lines, read_reply
from api.tests.conftest import ApiHarness
from api.tests.test_minutes import (  # noqa: F401 — autouse fixtures
    MEETING,
    Headers,
    _account,
    archive,
    clock,
    switched_on,
)

# A Saturday.
# 토요일.
DAY = date(2027, 1, 9)
MEMO = (
    "신입 모집은 3월 2일 시작\n\n"
    "  포스터는 홍보부가 다음 주 금요일까지  \n다과 예산 3만원\n논의만 함"
)


def _reply(**parts: Any) -> str:
    return json.dumps({"agenda": [], "content": [], "todos": [], "etc": [], **parts})


def _marks(*numbers: int) -> str:
    return "memo:" + ",".join(line_mark(memo_lines(MEMO)[n - 1]) for n in numbers)


def test_line_mark_matches_the_web() -> None:
    # The same pair is in web/src/lib/minutes.test.ts.
    # 같은 쌍이 web/src/lib/minutes.test.ts에도 있다.
    assert line_mark(" 다과 예산 3만원 ") == line_mark("다과 예산 3만원") == "1742e844"


@pytest.mark.parametrize(
    ("words", "expected"),
    [
        ("다음 주 금요일까지", "2027-01-15"),
        ("이번 주 일요일", "2027-01-10"),
        ("다다음주 월요일까지", "2027-01-18"),
        ("금요일까지", "2027-01-15"),
        ("토요일", "2027-01-09"),
        ("내일까지", "2027-01-10"),
        ("3일 뒤", "2027-01-12"),
        ("2주 후까지", "2027-01-23"),
        ("1월 15일(금)까지", "2027-01-15"),
        ("1/15", "2027-01-15"),
        ("20일까지", "2027-01-20"),
        ("2027-02-01", "2027-02-01"),
        # Already past in this year: the next one.
        # 올해는 이미 지난 날: 다음 해.
        ("1월 3일", "2028-01-03"),
        # Not clear enough to be one day: the words stay.
        # 하루로 정할 만큼 분명하지 않다: 적힌 말 그대로.
        ("다음 주", "다음 주"),
        ("이번 주 수요일까지", "이번 주 수요일까지"),
        ("금요일 전까지", "금요일 전까지"),
        ("5일까지", "5일까지"),
        ("2월 30일", "2월 30일"),
        ("개강 전", "개강 전"),
    ],
)
def test_due_date(words: str, expected: str) -> None:
    assert due_date(words, DAY) == expected


def test_lines_keep_their_evidence_only_when_it_holds() -> None:
    draft = read_reply(
        _reply(
            agenda=[" 신입  모집 ", ""],
            content=[
                {"text": "모집은 3월 2일에 시작함", "lines": [1]},
                {"text": "다과 예산은 30,000원으로 함", "lines": [3, 3, 99]},
                {"text": "다과 예산은 5만원으로 함", "lines": [3]},
                {"text": "없는 줄을 가리킴", "lines": [0, 7]},
                {"text": "번호가 아님", "lines": ["1", True]},
                {"text": "  ", "lines": [1]},
            ],
        ),
        MEMO,
        DAY,
    )
    assert draft.agenda == ["신입 모집"]
    assert [line.evidence for line in draft.body.content] == [
        _marks(1),
        _marks(3),
        None,
        None,
        None,
    ]
    assert all(line.by_ai for line in draft.body.content)


def test_a_number_in_a_topic_name_needs_no_evidence_of_its_own() -> None:
    draft = read_reply(
        _reply(
            agenda=["2월 다회", "9월 다회"],
            content=[
                {"text": "2월 다회 다과는 3만원으로 함", "lines": [2]},
                {"text": "2월 다회 다과는 4만원으로 함", "lines": [2]},
                # A topic the memo never names excuses nothing.
                # 메모에 없는 주제는 봐주지 않는다.
                {"text": "9월 다회 다과는 3만원으로 함", "lines": [2]},
            ],
        ),
        "2월 다회\n- 다과 3만원",
        DAY,
    )
    assert [line.evidence is not None for line in draft.body.content] == [True, False, False]


def test_todos_take_only_a_known_department_and_a_deadline_from_the_memo() -> None:
    todo = {"text": "포스터 만들기", "lines": [2]}
    draft = read_reply(
        _reply(
            todos=[
                {**todo, "department": "홍보부", "due": "다음주 금요일까지"},
                {**todo, "department": "디자인팀", "due": "내일까지"},
                {**todo, "department": "", "due": ""},
            ]
        ),
        MEMO,
        DAY,
    )
    assert [(t.department, t.due, t.done) for t in draft.body.todos] == [
        ("홍보부", "2027-01-15", False),
        (None, None, False),
        (None, None, False),
    ]


@pytest.mark.parametrize("reply", ['{"agenda": ["잘', "[]", _reply(agenda=["안건만"])])
def test_an_unusable_reply_is_an_error(reply: str) -> None:
    with pytest.raises(DraftError):
        read_reply(reply, MEMO, DAY)


# --- the routes ---
# --- 경로 ---

Model = dict[str, Any]
GOOD = _reply(
    agenda=["신입 모집"],
    content=[{"text": "모집은 3월 2일에 시작함", "lines": [1]}],
    todos=[{"text": "포스터 만들기", "department": "홍보부", "due": "", "lines": [2]}],
)


@pytest.fixture(autouse=True)
def model(monkeypatch: pytest.MonkeyPatch) -> Model:
    fake: Model = {"reply": GOOD, "calls": [], "gate": None}

    async def chat(messages: list[dict[str, Any]], **options: Any) -> str:
        fake["calls"].append((messages, options))
        if fake["gate"] is not None:
            await fake["gate"].wait()
        if isinstance(fake["reply"], Exception):
            raise fake["reply"]
        return str(fake["reply"])

    monkeypatch.setattr(local_llm, "chat", chat)
    return fake


async def _with_memo(client: Any, headers: Headers, memo: str = MEMO) -> dict[str, Any]:
    made = (await client.post("/minutes", headers=headers, json=MEETING)).json()
    url = f"/minutes/{made['id']}"
    saved = await client.patch(f"{url}/source", headers=headers, json={"memo": memo})
    return {**saved.json(), "url": url}


def _start(doc: dict[str, Any]) -> dict[str, Any]:
    return {"base_saved_at": doc["saved_at"], "base_memo_rev": doc["memo_rev"]}


async def test_a_draft_fills_the_minutes_as_a_new_version(
    api_harness: ApiHarness, model: Model
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _with_memo(client, writer)
    typed = {"content": [{"text": "손으로 쓴 줄"}]}
    doc.update((await client.patch(doc["url"], headers=writer, json={"body": typed})).json())
    assert doc["version"] == 1

    started = await client.post(f"{doc['url']}/draft", headers=writer, json=_start(doc))
    assert started.status_code == 202
    assert started.json()["status"] == "running"
    await minutes_draft.wait_for_draft()
    assert (await client.get(f"{doc['url']}/draft", headers=writer)).json()["status"] == "done"

    after = (await client.get(doc["url"], headers=writer)).json()
    assert after["agenda"] == ["신입 모집"]
    assert after["body"]["content"][0]["evidence"] == _marks(1)
    assert after["body"]["todos"][0]["department"] == "홍보부"
    # Typed a moment ago by the same person, and still in the history.
    # 같은 사람이 방금 쓴 것도 수정 기록에 남는다.
    assert after["version"] == 2
    first = (await client.get(f"{doc['url']}/versions/1", headers=writer)).json()
    assert first["body"]["content"][0]["text"] == "손으로 쓴 줄"
    (listed,) = (await client.get("/minutes", headers=writer)).json()
    assert listed["todo_total"] == 1

    messages, options = model["calls"][0]
    assert "[2] 포스터는 홍보부가 다음 주 금요일까지" in messages[1]["content"]
    assert options["json_schema"]["required"] == ["agenda", "content", "todos", "etc"]


async def test_an_agenda_a_person_wrote_stays(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _with_memo(client, writer)
    changed = await client.patch(doc["url"], headers=writer, json={"agenda": ["내가 쓴 안건"]})
    await client.post(f"{doc['url']}/draft", headers=writer, json=_start(changed.json()))
    await minutes_draft.wait_for_draft()
    assert (await client.get(doc["url"], headers=writer)).json()["agenda"] == ["내가 쓴 안건"]


async def test_only_that_semesters_roster_drafts_and_sees_evidence(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _with_memo(client, writer)
    await client.post(f"{doc['url']}/draft", headers=writer, json=_start(doc))
    await minutes_draft.wait_for_draft()

    others = [
        await _account(factory, "staff-next", roster=("2027-1",)),
        await _account(factory, "president-next", role="president"),
    ]
    for other in others:
        refused = await client.post(f"{doc['url']}/draft", headers=other, json=_start(doc))
        assert refused.status_code == 403
        assert (await client.get(f"{doc['url']}/draft", headers=other)).status_code == 403
        seen = (await client.get(doc["url"], headers=other)).json()
        assert seen["body"]["content"][0]["evidence"] is None
        version = (await client.get(f"{doc['url']}/versions/2", headers=other)).json()
        assert version["body"]["content"][0]["evidence"] is None

    # Saving without it must not wipe it for the people who do see it.
    # 근거를 못 보는 사람이 저장해도 보는 사람의 근거가 지워지면 안 된다.
    body = seen["body"]
    body["content"].append({"text": "새로 더한 줄", "evidence": "memo:deadbeef"})
    assert (
        await client.patch(doc["url"], headers=others[0], json={"body": body})
    ).status_code == 200
    kept = (await client.get(doc["url"], headers=writer)).json()["body"]["content"]
    assert [line["evidence"] for line in kept] == [_marks(1), None]


async def test_the_draft_is_refused_when_it_cannot_start(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, model: Model
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))

    async def code(doc: dict[str, Any], **other: Any) -> tuple[int, str]:
        asked = {**_start(doc), **other}
        refused = await client.post(f"{doc['url']}/draft", headers=writer, json=asked)
        return refused.status_code, refused.json()["error"]["code"]

    assert await code(await _with_memo(client, writer, " \n ")) == (400, "minutes_memo_empty")
    doc = await _with_memo(client, writer)
    assert await code(doc, base_memo_rev="old") == (409, "minutes_conflict")
    assert await code(doc, base_saved_at="2027-01-01T00:00:00Z") == (409, "minutes_conflict")
    monkeypatch.setattr(settings, "minutes_draft_max_chars", 10)
    assert await code(doc) == (400, "minutes_memo_too_long")
    assert model["calls"] == []


async def test_one_draft_at_a_time_and_an_edit_meanwhile_wins(
    api_harness: ApiHarness,
    model: Model,
    clock: dict[str, datetime],  # noqa: F811
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    first, second = await _with_memo(client, writer), await _with_memo(client, writer)
    model["gate"] = asyncio.Event()

    await client.post(f"{first['url']}/draft", headers=writer, json=_start(first))
    busy = await client.post(f"{second['url']}/draft", headers=writer, json=_start(second))
    assert busy.json()["error"]["code"] == "minutes_draft_busy"

    clock["at"] += timedelta(seconds=30)
    typed = {"content": [{"text": "그 사이 쓴 줄"}]}
    await client.patch(first["url"], headers=writer, json={"body": typed})
    model["gate"].set()
    await minutes_draft.wait_for_draft()

    state = (await client.get(f"{first['url']}/draft", headers=writer)).json()
    assert state["status"] == "failed"
    assert "고쳐져" in state["message"]
    kept = (await client.get(first["url"], headers=writer)).json()
    assert kept["body"]["content"][0]["text"] == "그 사이 쓴 줄"


@pytest.mark.parametrize(
    ("reply", "told"),
    [
        ('{"agenda": ["잘', "끝까지 쓰지 못했습니다"),
        ("[]", minutes_draft.FAILED_MESSAGE),
        (TimeoutError("memo text in the error"), minutes_draft.FAILED_MESSAGE),
    ],
)
async def test_a_failed_draft_changes_nothing(
    api_harness: ApiHarness, model: Model, reply: object, told: str
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _with_memo(client, writer)
    model["reply"] = reply
    await client.post(f"{doc['url']}/draft", headers=writer, json=_start(doc))
    await minutes_draft.wait_for_draft()

    state = (await client.get(f"{doc['url']}/draft", headers=writer)).json()
    assert state["status"] == "failed"
    assert told in state["message"]
    after = (await client.get(doc["url"], headers=writer)).json()
    assert (after["version"], after["body"]) == (1, doc["body"])
