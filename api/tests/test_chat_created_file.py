"""A file made inside an answer: the chat turn, the saved record, and the download,
over in-memory SQLite with the graph mocked (운하 2027-01-01).

답 안에서 만든 파일: 채팅 턴, 저장된 기록, 내려받기. 그래프를 모킹한 인메모리 SQLite
위에서 돈다 (운하 2027-01-01).
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app import created_files
from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import Message, User
from api.app.jobs import answer_turn
from api.app.routes import chat as chat_mod
from api.tests.conftest import ApiHarness

DOCUMENT = "# 신입 부원 안내문\n\n개인 컵을 가져옵니다 [1].\n\n## 준비물\n\n- 필기구"
_SOURCE = {
    "payload": {"doc_id": "d1", "chunk_index": 0, "source_file": "신입 안내.md"},
    "rerank_score": 0.9,
}
_CITATION = {
    "kind": "doc",
    "marker": 1,
    "source_file": "신입 안내.md",
    "locator": "1쪽",
    "category": "테스트",
    "semester": None,
    "snippet": "개인 컵을 가져옵니다.",
}


def _create_turn(
    *,
    file_format: str | None = "pdf",
    revise: bool = False,
    grounded: bool = True,
    document: str = DOCUMENT,
) -> tuple[dict[str, Any], ...]:
    return (
        {
            "router": {
                "route": "create_request",
                "retries": 0,
                "file_format": file_format,
                "revise": revise,
            }
        },
        {
            "rerank": {
                "reranked": [_SOURCE] if grounded else [],
                "route_after": "generate_document",
            }
        },
        {
            "generate_document": {
                "answer": document,
                "model_used": "local-model",
                "document": True,
                "document_grounded": grounded,
            }
        },
        {"cite": {"answer": document, "citations": [_CITATION] if grounded else []}},
    )


_PLAIN_TURN = (
    {"router": {"route": "knowledge_query", "retries": 0, "file_format": None, "revise": False}},
    {"rerank": {"reranked": [], "route_after": "generate"}},
    {"generate": {"answer": "회비는 자료에 없습니다.", "model_used": "local-model"}},
    {"cite": {"answer": "회비는 자료에 없습니다.", "citations": []}},
)


class FakeGraph:
    def __init__(self, updates: tuple[dict[str, Any], ...], states: list[dict[str, Any]]) -> None:
        self._updates = updates
        self._states = states

    async def astream(
        self, state: Any, config: Any, stream_mode: str
    ) -> AsyncIterator[dict[str, Any]]:
        self._states.append(dict(state))
        for update in self._updates:
            yield update


def _graph(app: Any, updates: tuple[dict[str, Any], ...]) -> list[dict[str, Any]]:
    states: list[dict[str, Any]] = []
    app.dependency_overrides[chat_mod.get_graph] = lambda: FakeGraph(updates, states)
    return states


@pytest.fixture(autouse=True)
def _setup(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    async def fake_title(question: str) -> str:
        return ""

    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: True)
    monkeypatch.setattr(answer_turn, "_auto_title", fake_title)
    (tmp_path / created_files.MARKER_NAME).write_text("", encoding="utf-8")
    monkeypatch.setattr(settings, "archive_dir", tmp_path)
    return tmp_path


async def _seed_user(
    factory: async_sessionmaker[AsyncSession], name: str = "staff", role: str = "staff"
) -> tuple[User, dict[str, str]]:
    async with factory() as session:
        user = User(
            email=f"{name}@test.local",
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    token = create_access_token(user.id, user.email, user.role)
    return user, {"Authorization": f"Bearer {token}"}


def _events(sse_text: str) -> list[tuple[str, dict[str, Any]]]:
    out: list[tuple[str, dict[str, Any]]] = []
    event = ""
    for line in sse_text.splitlines():
        if line.startswith("event: "):
            event = line[7:]
        elif line.startswith("data: "):
            out.append((event, json.loads(line[6:])))
    return out


def _answer_text(events: list[tuple[str, dict[str, Any]]]) -> str:
    return "".join(str(data["text"]) for event, data in events if event == "token")


async def _ask(
    api_harness: ApiHarness,
    headers: dict[str, str],
    query: str,
    session_id: str | None = None,
) -> list[tuple[str, dict[str, Any]]]:
    client, _, _ = api_harness
    body: dict[str, Any] = {"query": query}
    if session_id is not None:
        body["session_id"] = session_id
    resp = await client.post("/chat/stream", json=body, headers=headers)
    assert resp.status_code == 200
    return _events(resp.text)


def _session_id(events: list[tuple[str, dict[str, Any]]]) -> str:
    return str(next(data["session_id"] for event, data in events if event == "session"))


async def _answers(factory: async_sessionmaker[AsyncSession], session_id: str) -> list[Message]:
    async with factory() as session:
        rows = await session.execute(
            select(Message)
            .where(Message.session_id == uuid.UUID(session_id), Message.role == "assistant")
            .order_by(Message.sequence_no)
        )
        return list(rows.scalars())


def _file_url(session_id: str, message_id: uuid.UUID, file_format: str) -> str:
    return f"/sessions/{session_id}/messages/{message_id}/file?format={file_format}"


# ── The turn ─────────────────────────────────────────────────────────────────
async def test_a_create_turn_saves_the_file_and_answers_with_a_written_reply(
    api_harness: ApiHarness, _setup: Path
) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _graph(app, _create_turn())

    events = await _ask(api_harness, headers, "신입 부원 안내문 PDF로 만들어줘")
    kinds = [event for event, _ in events]
    assert kinds[-1] == "done"
    assert kinds.index("citations") < kinds.index("file") < kinds.index("token")
    labels = [data["label"] for event, data in events if event == "status"]
    assert answer_turn.CREATING_LABEL in labels
    # The document body is never streamed as the answer; the reply is the code's.
    # 문서 본문은 답으로 흘려 보내지 않는다. 답 글은 코드가 쓴다.
    assert _answer_text(events) == "'신입 부원 안내문' 문서를 만들었어요."

    session_id = _session_id(events)
    (answer,) = await _answers(factory, session_id)
    file_event = next(data for event, data in events if event == "file")
    assert file_event["session_id"] == session_id
    assert file_event["message_id"] == str(answer.id)
    record = file_event["file"]
    assert record["title"] == "신입 부원 안내문"
    assert record["formats"] == ["docx", "pdf"]
    assert record["format"] == "pdf"
    assert record["version"] == 1 and record["replaces"] is None

    assert answer.content == "'신입 부원 안내문' 문서를 만들었어요."
    assert answer.status == "completed"
    assert answer.meta["route"] == "create_request"
    assert answer.meta["created_file"] == record
    assert answer.meta["citations"] == [_CITATION]

    folder = _setup / "created" / record["created_on"][:4] / record["created_on"][5:7]
    folder = folder / record["id"]
    markdown = (folder / "document.md").read_text(encoding="utf-8")
    assert markdown == "# 신입 부원 안내문\n\n개인 컵을 가져옵니다.\n\n## 준비물\n\n- 필기구\n"
    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    assert meta["references"] == [{"name": "신입 안내.md", "locator": "1쪽"}]
    assert meta["message_id"] == str(answer.id)


async def test_without_material_the_reply_says_so(api_harness: ApiHarness) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _graph(app, _create_turn(grounded=False))

    events = await _ask(api_harness, headers, "위 내용을 PDF로 정리해줘")
    assert _answer_text(events) == (
        "'신입 부원 안내문' 문서를 만들었어요. 찾은 자료 없이 대화 내용으로 만들었어요."
    )
    (answer,) = await _answers(factory, _session_id(events))
    assert answer.meta["created_file"]["title"] == "신입 부원 안내문"


async def test_personal_data_is_masked_in_the_file(api_harness: ApiHarness, _setup: Path) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _graph(app, _create_turn(document="# 연락처\n\n총무 연락처는 010-1234-5678입니다 [1]."))

    events = await _ask(api_harness, headers, "연락처를 워드로 만들어줘")
    record = next(data for event, data in events if event == "file")["file"]
    path = created_files.stored_path(record, "docx")
    assert path is not None
    markdown = (path.parent / "document.md").read_text(encoding="utf-8")
    assert "010-1234-5678" not in markdown


async def test_when_the_archive_is_not_there_the_document_comes_as_text(
    api_harness: ApiHarness, _setup: Path
) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    (_setup / created_files.MARKER_NAME).unlink()
    _graph(app, _create_turn())

    events = await _ask(api_harness, headers, "신입 부원 안내문 PDF로 만들어줘")
    assert "file" not in [event for event, _ in events]
    text = _answer_text(events)
    assert text.startswith(answer_turn.SAVE_FAILED)
    assert "개인 컵을 가져옵니다 [1]." in text
    (answer,) = await _answers(factory, _session_id(events))
    assert "created_file" not in answer.meta
    assert answer.status == "completed"
    assert not (_setup / "created").exists()


async def test_a_refusal_is_the_answer_and_no_file_is_made(
    api_harness: ApiHarness, _setup: Path
) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    turn = list(_create_turn(grounded=False))
    turn[2] = {
        "generate_document": {
            "answer": "그 요청은 도와드릴 수 없어요.",
            "model_used": "local-model",
            "document": False,
            "document_grounded": False,
        }
    }
    turn[3] = {"cite": {"answer": "그 요청은 도와드릴 수 없어요.", "citations": []}}
    _graph(app, tuple(turn))

    events = await _ask(api_harness, headers, "PDF로 만들어줘")
    assert "file" not in [event for event, _ in events]
    assert _answer_text(events) == "그 요청은 도와드릴 수 없어요."
    (answer,) = await _answers(factory, _session_id(events))
    assert "created_file" not in answer.meta
    assert not (_setup / "created").exists()


# ── The next turn ────────────────────────────────────────────────────────────
async def test_the_next_turn_is_told_about_the_file_just_made(api_harness: ApiHarness) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _graph(app, _create_turn())
    first = await _ask(api_harness, headers, "신입 부원 안내문 PDF로 만들어줘")
    session_id = _session_id(first)
    record = next(data for event, data in first if event == "file")["file"]

    states = _graph(app, _PLAIN_TURN)
    await _ask(api_harness, headers, "회비는 얼마예요?", session_id)
    previous = states[0]["previous_document"]
    assert previous["id"] == record["id"]
    assert previous["fresh"] is True
    assert previous["markdown"].startswith("# 신입 부원 안내문\n\n개인 컵을 가져옵니다.")
    assert previous["references"] == [{"name": "신입 안내.md", "locator": "1쪽"}]

    # After another answer the file is still known, but no longer the last answer.
    # 다른 답이 하나 지나면 파일은 여전히 알지만 바로 앞 답은 아니다.
    states = _graph(app, _PLAIN_TURN)
    await _ask(api_harness, headers, "그럼 모임은 언제예요?", session_id)
    assert states[0]["previous_document"]["id"] == record["id"]
    assert states[0]["previous_document"]["fresh"] is False


async def test_a_chat_without_a_made_file_has_no_previous_document(
    api_harness: ApiHarness,
) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    states = _graph(app, _PLAIN_TURN)
    first = await _ask(api_harness, headers, "회비는 얼마예요?")
    await _ask(api_harness, headers, "모임은 언제예요?", _session_id(first))
    assert [state["previous_document"] for state in states] == [None, None]


async def test_a_change_request_makes_the_next_version_and_keeps_the_sources(
    api_harness: ApiHarness,
) -> None:
    _, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _graph(app, _create_turn())
    first = await _ask(api_harness, headers, "신입 부원 안내문 PDF로 만들어줘")
    session_id = _session_id(first)
    first_record = next(data for event, data in first if event == "file")["file"]

    revised = "# 신입 부원 안내문\n\n개인 컵을 가져옵니다.\n\n| 항목 | 값 |\n|---|---|\n| 컵 | 1 |"
    _graph(app, _create_turn(file_format=None, revise=True, grounded=False, document=revised))
    second = await _ask(api_harness, headers, "표 하나 추가해서 다시", session_id)
    record = next(data for event, data in second if event == "file")["file"]
    assert record["version"] == 2
    assert record["replaces"] == first_record["id"]
    assert record["format"] is None
    # The earlier version's sources stay, so this is not a file made from nothing.
    # 앞 버전의 참고 자료가 남으므로, 자료 없이 만든 파일이 아니다.
    assert _answer_text(second) == "'신입 부원 안내문' 문서를 만들었어요."
    previous = created_files.load_previous(record)
    assert previous is not None
    assert previous["references"] == [{"name": "신입 안내.md", "locator": "1쪽"}]
    # The first file is still there to download.
    # 첫 파일도 그대로 받을 수 있다.
    assert created_files.stored_path(first_record, "pdf") is not None


# ── The download ─────────────────────────────────────────────────────────────
async def _made_file(api_harness: ApiHarness, headers: dict[str, str]) -> tuple[str, uuid.UUID]:
    _, factory, app = api_harness
    _graph(app, _create_turn())
    events = await _ask(api_harness, headers, "신입 부원 안내문 PDF로 만들어줘")
    session_id = _session_id(events)
    (answer,) = await _answers(factory, session_id)
    return session_id, answer.id


async def test_the_owner_downloads_word_pdf_and_the_preview(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory)
    session_id, message_id = await _made_file(api_harness, headers)

    word = await client.get(_file_url(session_id, message_id, "docx"), headers=headers)
    assert word.status_code == 200
    assert word.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    assert word.headers["cache-control"] == "no-store"
    assert "attachment" in word.headers["content-disposition"]
    assert "filename*=utf-8''" in word.headers["content-disposition"].lower()
    assert word.content.startswith(b"PK")

    pdf = await client.get(_file_url(session_id, message_id, "pdf"), headers=headers)
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF")

    # No format named: Word.
    # 형식을 말하지 않으면 Word다.
    default = await client.get(
        f"/sessions/{session_id}/messages/{message_id}/file", headers=headers
    )
    assert default.status_code == 200 and default.content.startswith(b"PK")

    preview = await client.get(_file_url(session_id, message_id, "md"), headers=headers)
    assert preview.status_code == 200
    assert preview.headers["content-type"].startswith("text/markdown")
    assert preview.text.startswith("개인 컵을 가져옵니다.")
    assert "## 참고 자료\n\n1. 신입 안내.md (1쪽)" in preview.text

    unknown = await client.get(_file_url(session_id, message_id, "hwp"), headers=headers)
    assert unknown.status_code == 422


async def test_nobody_else_can_take_the_file(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory)
    _, other = await _seed_user(factory, name="other")
    session_id, message_id = await _made_file(api_harness, headers)

    for file_format in ("docx", "pdf", "md"):
        resp = await client.get(_file_url(session_id, message_id, file_format), headers=other)
        assert resp.status_code == 404
    anonymous = await client.get(_file_url(session_id, message_id, "docx"))
    assert anonymous.status_code == 401


async def test_after_the_chat_is_deleted_the_file_cannot_be_seen_or_taken(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory)
    session_id, message_id = await _made_file(api_harness, headers)
    (answer,) = await _answers(factory, session_id)
    record = answer.meta["created_file"]

    deleted = await client.delete(f"/sessions/{session_id}", headers=headers)
    assert deleted.status_code == 204
    for file_format in ("docx", "pdf", "md"):
        resp = await client.get(_file_url(session_id, message_id, file_format), headers=headers)
        assert resp.status_code == 404
    # The file itself stays in the archive.
    # 파일 자체는 아카이브에 남는다.
    assert created_files.stored_path(record, "docx") is not None


async def test_a_deleted_message_or_one_without_a_file_gives_nothing(
    api_harness: ApiHarness,
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    session_id, message_id = await _made_file(api_harness, headers)

    _graph(app, _PLAIN_TURN)
    await _ask(api_harness, headers, "회비는 얼마예요?", session_id)
    plain = (await _answers(factory, session_id))[1]
    resp = await client.get(_file_url(session_id, plain.id, "docx"), headers=headers)
    assert resp.status_code == 404

    # A message of another chat is not reachable through this one.
    # 다른 대화의 메시지는 이 대화를 거쳐 닿지 않는다.
    _graph(app, _PLAIN_TURN)
    other_chat = _session_id(await _ask(api_harness, headers, "다른 대화의 질문"))
    resp = await client.get(_file_url(other_chat, message_id, "docx"), headers=headers)
    assert resp.status_code == 404

    async with factory() as session:
        row = await session.get(Message, message_id)
        assert row is not None
        row.deleted_at = datetime.now(UTC)
        await session.commit()
    resp = await client.get(_file_url(session_id, message_id, "docx"), headers=headers)
    assert resp.status_code == 404
    missing = await client.get(_file_url(session_id, uuid.uuid4(), "docx"), headers=headers)
    assert missing.status_code == 404
