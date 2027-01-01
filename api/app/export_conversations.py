"""Markdown export for a person's own conversations (운하 결정 2026-12-19), and the
pieces the Word export shares with it (운하 결정 2027-01-01).

내 대화의 Markdown 내보내기 (운하 결정 2026-12-19)와, Word 내보내기가 같이 쓰는 부분
(운하 결정 2027-01-01).

Pure formatting helpers: the route checks ownership and passes the rows. Only the
completed text turns leave; citation markers stay in the answer, but source names,
locators, and URLs are never written (운하 결정 1a: numbers only).

순수 형식 함수: 소유권은 라우트가 확인하고 행을 넘긴다. 완료된 글 턴만 나가고,
인용 marker는 답에 남지만 자료 이름·위치·URL은 쓰지 않는다 (운하 결정 1a: 번호만).
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import NamedTuple

from api.app.db.models import Message


class ExportTurn(NamedTuple):
    """One turn as an export needs it: who spoke and the text, nothing else.

    내보내기에 필요한 만큼의 턴: 누가 말했는지와 글뿐이다.
    """

    mine: bool
    text: str


def conversation_title(value: str) -> str:
    return " ".join(value.split()) or "제목 없는 대화"


def is_exportable(message: Message) -> bool:
    """A turn that may leave in an export: not deleted, with text, mine or a finished answer.

    내보내기에 나갈 수 있는 턴: 지워지지 않았고 글이 있으며, 내 글이거나 끝난 답.
    """
    if message.deleted_at is not None or not message.content.strip():
        return False
    if message.role == "user":
        return True
    return message.role == "assistant" and message.status == "completed"


def export_turns(messages: Sequence[Message]) -> list[ExportTurn]:
    """The turns that may leave, as plain values a worker thread can read safely.

    나갈 수 있는 턴만, 작업 스레드가 안전하게 읽을 수 있는 값으로 옮긴다.
    """
    return [
        ExportTurn(mine=message.role == "user", text=message.content.strip())
        for message in messages
        if is_exportable(message)
    ]


def build_conversation_markdown(title: str, messages: Sequence[Message], exported_on: str) -> str:
    """One conversation as Markdown: title, export date, then my and AI turns.

    대화 하나를 Markdown으로: 제목, 내보낸 날, 그다음 나와 AI의 턴.
    """
    lines: list[str] = [f"# {conversation_title(title)}", f"- 내보낸 날: {exported_on}", ""]
    for message in messages:
        if not is_exportable(message):
            continue
        heading = "## 나" if message.role == "user" else "## 다정 AI"
        lines.extend([heading, "", message.content.strip(), ""])
    return "\n".join(lines).rstrip() + "\n"


def build_export_markdown(
    conversations: Sequence[tuple[str, Sequence[Message]]], exported_on: str
) -> str:
    """One file for one or more conversations, split by horizontal rules.

    대화 하나 이상을 한 파일로. 사이에 가로줄을 둔다.
    """
    parts = [
        build_conversation_markdown(title, messages, exported_on).rstrip()
        for title, messages in conversations
    ]
    return "\n\n---\n\n".join(parts) + "\n"


def export_filename(count: int, exported_on: str, extension: str = "md") -> str:
    """Date-only file name, never a person's name; single vs several differ.

    날짜만 쓰는 파일 이름, 사람 이름 없음. 하나와 여러 개를 구분한다.
    """
    stem = f"chat-{exported_on}" if count == 1 else f"dajung-chats-{exported_on}"
    return f"{stem}.{extension}"
