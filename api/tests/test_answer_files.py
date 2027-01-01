"""Shared files named in the notes an answer cites (운하 2027-01-01).

답이 인용한 노트에 이름이 적힌 공유 파일 (운하 2027-01-01).
"""

from __future__ import annotations

import unicodedata
import uuid
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.answer_files import named_shared_files
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import Message, SharedFile, User
from api.app.jobs import answer_turn
from api.app.routes import chat as chat_mod
from api.tests.conftest import ApiHarness
from api.tests.test_chat_stream import _override_graph

LOGO = uuid.uuid4()
FORM = uuid.uuid4()
SHARED = {LOGO: "추가/새 로고 png.png", FORM: "서식/신청서.hwp"}
CITED = [{"kind": "doc", "marker": 1}]


def _note(text: str, curated: bool = True) -> list[dict[str, Any]]:
    return [{"payload": {"text": text, "curated": curated}}]


@pytest.mark.parametrize(
    "text",
    [
        "파일은 `추가/새 로고 png.png`다.",
        "파일은 `새 로고 png.png`다.",
        "파일은 `data/추가/새 로고 png.png`다.",
        "파일은 `추가/새 로고\npng.png`다.",
    ],
)
def test_a_name_or_path_written_as_code_finds_the_file(text: str) -> None:
    assert named_shared_files(CITED, _note(text), SHARED) == [LOGO]


@pytest.mark.parametrize(
    "text",
    [
        "새 로고 png.png를 쓴다.",  # not written as code / 코드로 적지 않음
        "`로고 png.png`",  # only the end of the name / 이름의 끝부분만
        "`옛것/새 로고 png.png`",  # another folder / 다른 폴더
        "`추가/`",
    ],
)
def test_other_wording_finds_nothing(text: str) -> None:
    assert named_shared_files(CITED, _note(text), SHARED) == []


def test_only_cited_curated_notes_count() -> None:
    text = "`서식/신청서.hwp`"
    assert named_shared_files([], _note(text), SHARED) == []
    assert named_shared_files(CITED, _note(text, curated=False), SHARED) == []
    assert named_shared_files([{"kind": "doc", "marker": 2}], _note(text), SHARED) == []
    assert named_shared_files([{"kind": "web", "title": "x"}], _note(text), SHARED) == []


def test_a_name_that_fits_two_files_is_skipped_but_its_path_is_not() -> None:
    other = uuid.uuid4()
    shared = {**SHARED, other: "옛것/신청서.hwp"}
    assert named_shared_files(CITED, _note("`신청서.hwp`"), shared) == []
    assert named_shared_files(CITED, _note("`서식/신청서.hwp`"), shared) == [FORM]


def test_decomposed_hangul_on_disk_still_matches_and_repeats_count_once() -> None:
    shared = {LOGO: unicodedata.normalize("NFD", SHARED[LOGO])}
    text = "`새 로고 png.png`, 다시 `추가/새 로고 png.png`"
    assert named_shared_files(CITED, _note(text), shared) == [LOGO]


async def _ask(
    harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, role: str
) -> tuple[dict[str, Any], str]:
    """One answer citing a note that names a shared file; its metadata and the file's id.

    공유 파일이 적힌 노트를 인용한 답 하나. 그 답의 metadata와 파일 id.
    """
    client, factory, app = harness
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: True)

    async def no_title(question: str) -> str:
        return ""

    monkeypatch.setattr(answer_turn, "_auto_title", no_title)
    file_id, headers = await _seed(factory, role)
    _override_graph(
        app,
        {"router": {"route": "handover_query", "retries": 0}},
        {"rerank": {"reranked": _note("`추가/새 로고 png.png`"), "route_after": "generate"}},
        {"generate": {"answer": "로고입니다 [1]", "model_used": "gemma-4"}},
        {"cite": {"answer": "로고입니다 [1]", "citations": CITED}},
    )
    response = await client.post("/chat/stream", json={"query": "질문"}, headers=headers)
    assert response.status_code == 200
    async with factory() as session:
        row = (
            (await session.execute(select(Message).where(Message.role == "assistant")))
            .scalars()
            .one()
        )
    assert row.status == "completed" and row.content == "로고입니다 [1]"
    return row.meta, file_id


async def _seed(factory: async_sessionmaker[AsyncSession], role: str) -> tuple[str, dict[str, str]]:
    async with factory() as session:
        user = User(
            email=f"{role}@test.local",
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.flush()
        shared = SharedFile(path="추가/새 로고 png.png", added_by=user.id)
        session.add(shared)
        await session.commit()
        token = create_access_token(user.id, user.email, user.role)
        return str(shared.id), {"Authorization": f"Bearer {token}"}


async def test_the_answer_keeps_the_file_id_for_staff(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    meta, file_id = await _ask(api_harness, monkeypatch, "staff")
    assert meta["shared_files"] == [file_id]


async def test_members_get_no_file_ids(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    meta, _ = await _ask(api_harness, monkeypatch, "member")
    assert "shared_files" not in meta


async def test_a_failed_lookup_never_costs_the_answer(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*args: object) -> list[uuid.UUID]:
        raise RuntimeError("boom")

    monkeypatch.setattr(answer_turn, "named_shared_files", broken)
    meta, _ = await _ask(api_harness, monkeypatch, "staff")
    assert "shared_files" not in meta
