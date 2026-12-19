"""Markdown export for a person's own conversations (운하 결정 2026-12-19).

내 대화의 Markdown 내보내기 (운하 결정 2026-12-19).

Pure formatting helpers: the route checks ownership and passes the rows. Only the
completed text turns leave; citation markers stay in the answer, but source names,
locators, and URLs are never written (운하 결정 1a: numbers only).

순수 형식 함수: 소유권은 라우트가 확인하고 행을 넘긴다. 완료된 글 턴만 나가고,
인용 marker는 답에 남지만 자료 이름·위치·URL은 쓰지 않는다 (운하 결정 1a: 번호만).
"""

from __future__ import annotations

from collections.abc import Sequence

from api.app.db.models import Message


def _title(value: str) -> str:
    return " ".join(value.split()) or "제목 없는 대화"


def build_conversation_markdown(title: str, messages: Sequence[Message], exported_on: str) -> str:
    """One conversation as Markdown: title, export date, then my and AI turns.

    대화 하나를 Markdown으로: 제목, 내보낸 날, 그다음 나와 AI의 턴.
    """
    lines: list[str] = [f"# {_title(title)}", f"- 내보낸 날: {exported_on}", ""]
    for message in messages:
        if message.deleted_at is not None:
            continue
        if message.role == "user":
            body = message.content.strip()
            if not body:
                continue
            lines.extend(["## 나", "", body, ""])
        elif message.role == "assistant":
            if message.status != "completed":
                continue
            body = message.content.strip()
            if not body:
                continue
            lines.extend(["## 다정 AI", "", body, ""])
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


def export_filename(count: int, exported_on: str) -> str:
    """Date-only file name, never a person's name; single vs several differ.

    날짜만 쓰는 파일 이름, 사람 이름 없음. 하나와 여러 개를 구분한다.
    """
    return f"chat-{exported_on}.md" if count == 1 else f"dajung-chats-{exported_on}.md"
