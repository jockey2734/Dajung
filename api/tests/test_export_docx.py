"""Word export of my conversations: the file builder and both export routes, over
synthetic data.

내 대화의 Word 내보내기 테스트: 파일 만들기와 두 내보내기 경로 (합성 데이터).
"""

from __future__ import annotations

import io
import re
import zipfile
from datetime import UTC, datetime

import pytest
from docx import Document
from docx.document import Document as WordDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, User
from api.app.export_conversations import ExportTurn
from api.app.export_docx import DOCX_MEDIA_TYPE, build_export_docx
from api.tests.conftest import ApiHarness

ANSWER = """# 차 우리는 법

**대홍포**는 **95℃**로 우립니다 [1]. *천천히* 우리고 ~~예전 기준~~은 쓰지 않습니다.
`다관`을 먼저 데웁니다. [동아리 안내](https://example.com/guide)를 보세요.

3. 다관을 데웁니다.
4. 찻잎을 넣습니다.
   - 물은 식혀서 씁니다.

- 찻잎은 그늘에 둡니다.

| 차 | 온도 |
|---|---:|
| 대홍포 | 95℃ |

> 서두르지 않습니다.

```
uv run sample --flag
second line
```
"""

CITATIONS = {
    "route": "knowledge_query",
    "citations": [
        {
            "kind": "doc",
            "marker": 1,
            "source_file": "비밀자료.md",
            "locator": "3절",
            "snippet": "자료 내용",
        },
        {"kind": "web", "title": "웹 문서", "url": "https://example.org/secret"},
    ],
}


def _open(data: bytes) -> WordDocument:
    return Document(io.BytesIO(data))


def _build(*turns: ExportTurn, title: str = "차 이야기") -> WordDocument:
    return _open(build_export_docx([(title, list(turns))], "2027-01-01"))


def _texts(document: WordDocument, style: str | None = None) -> list[str]:
    return [
        paragraph.text
        for paragraph in document.paragraphs
        if style is None or (paragraph.style is not None and paragraph.style.name == style)
    ]


def test_title_date_and_speakers_come_in_conversation_order() -> None:
    document = _build(ExportTurn(True, "회비 얼마야?"), ExportTurn(False, "학기당 2만원입니다 [1]"))

    assert _texts(document, "Title") == ["차 이야기"]
    assert _texts(document, "Heading 1") == ["나", "다정 AI"]
    texts = _texts(document)
    assert texts.index("내보낸 날: 2027-01-01") == 1
    assert (
        texts.index("나")
        < texts.index("회비 얼마야?")
        < texts.index("다정 AI")
        < texts.index("학기당 2만원입니다")
    )


def test_my_question_goes_in_as_typed() -> None:
    document = _build(ExportTurn(True, "**굵게 아님**\n둘째 줄\n\n# 제목 아님"))

    texts = _texts(document)
    assert "**굵게 아님**\n둘째 줄" in texts
    assert "# 제목 아님" in texts
    assert _texts(document, "Heading 2") == []
    assert not any(run.bold for paragraph in document.paragraphs[2:] for run in paragraph.runs)


def test_answer_markdown_becomes_word_formatting() -> None:
    document = _build(ExportTurn(False, ANSWER))

    runs = [run for paragraph in document.paragraphs for run in paragraph.runs]
    assert _texts(document, "Heading 2") == ["차 우리는 법"]
    assert {"대홍포", "95℃"} <= {run.text for run in runs if run.bold}
    assert {run.text for run in runs if run.italic} == {"천천히"}
    assert {run.text for run in runs if run.font.strike} == {"예전 기준"}
    assert {run.text for run in runs if run.font.name == "Consolas"} == {
        "다관",
        "uv run sample --flag\nsecond line",
    }

    # List marks are text, so the numbers are the answer's own in any program.
    # 목록 표시는 글자라서 어느 프로그램에서나 번호가 답과 같다.
    texts = _texts(document)
    for line in (
        "3.\t다관을 데웁니다.",
        "4.\t찻잎을 넣습니다.",
        "◦\t물은 식혀서 씁니다.",
        "•\t찻잎은 그늘에 둡니다.",
        "서두르지 않습니다.",
    ):
        assert line in texts

    links = [
        (link.text, link.address)
        for paragraph in document.paragraphs
        for link in paragraph.hyperlinks
    ]
    assert links == [("동아리 안내", "https://example.com/guide")]

    table = document.tables[0]
    assert [[cell.text for cell in row.cells] for row in table.rows] == [
        ["차", "온도"],
        ["대홍포", "95℃"],
    ]
    assert all(run.bold for cell in table.rows[0].cells for run in cell.paragraphs[0].runs)
    assert table.cell(1, 1).paragraphs[0].alignment == WD_ALIGN_PARAGRAPH.RIGHT

    # Neither the citation number nor any of the Markdown marks is left.
    # 인용 번호도 Markdown 표시도 남지 않는다.
    whole = "\n".join(texts)
    assert "95℃로 우립니다. 천천히" in whole
    for mark in ("[1]", "**", "~~", "`", "# ", "|", "> "):
        assert mark not in whole


def test_citation_numbers_are_left_out_of_answers_only() -> None:
    # 운하, 2027-01-01: a Word file shows no [n]; outside the chat it points nowhere.
    # 운하 2027-01-01: Word 파일에는 [n]이 보이지 않는다. 채팅 밖에서는 가리키는 것이 없다.
    answer = (
        "회비는 **2만원**입니다 [1][2]. 개강 첫 주에 냅니다 [3] [4]\n\n"
        "[5] 맨 앞에 붙은 번호도 뺍니다.\n\n"
        "- 목록 안 [6]\n\n"
        "`rows[0]`과 아래 코드는 그대로입니다.\n\n"
        "```\nvalue = rows[1]\n```\n\n"
        "| 항목 | 값 |\n|---|---|\n| 회비 [7] | [8] |\n"
    )
    document = _build(ExportTurn(True, "[1]번 자료가 뭐야?"), ExportTurn(False, answer))

    texts = _texts(document)
    assert "[1]번 자료가 뭐야?" in texts
    assert "회비는 2만원입니다. 개강 첫 주에 냅니다" in texts
    assert "맨 앞에 붙은 번호도 뺍니다." in texts
    assert "•\t목록 안" in texts
    assert "rows[0]과 아래 코드는 그대로입니다." in texts
    assert "value = rows[1]" in texts
    assert [cell.text for cell in document.tables[0].rows[1].cells] == ["회비", ""]


def test_bold_left_as_marks_is_fixed_only_next_to_korean() -> None:
    document = _build(
        ExportTurn(False, '물은 **70~80℃**로 식히고 **회비(2만원)**입니다. x **"q"**y 그대로.')
    )

    paragraph = document.paragraphs[-1]
    assert {run.text for run in paragraph.runs if run.bold} == {"70~80℃", "회비(2만원)"}
    assert paragraph.text == '물은 70~80℃로 식히고 회비(2만원)입니다. x **"q"**y 그대로.'


def test_characters_a_word_file_cannot_hold_are_dropped() -> None:
    document = _build(ExportTurn(False, "첫 줄\x00\x0b 끝 <b>태그</b>"), title="제\x07목")

    assert _texts(document, "Title") == ["제목"]
    assert document.paragraphs[-1].text == "첫 줄 끝 <b>태그</b>"


def test_several_conversations_each_start_on_a_new_page() -> None:
    data = build_export_docx(
        [("첫 대화", [ExportTurn(True, "하나")]), ("  ", [ExportTurn(False, "둘")])], "2027-01-01"
    )

    document = _open(data)
    titles = [
        paragraph
        for paragraph in document.paragraphs
        if paragraph.style is not None and paragraph.style.name == "Title"
    ]
    assert [title.text for title in titles] == ["첫 대화", "제목 없는 대화"]
    assert not titles[0].paragraph_format.page_break_before
    assert titles[1].paragraph_format.page_break_before is True


def test_file_properties_name_the_export_not_a_person() -> None:
    document = _build(ExportTurn(True, "하나"))

    properties = document.core_properties
    assert properties.author == "다정 AI"
    assert properties.last_modified_by == "다정 AI"
    assert properties.title == "차 이야기"
    assert properties.comments == ""
    assert properties.created == datetime(2027, 1, 1, tzinfo=UTC)


# ── Routes ──────────────────────────────────────────────────────────────────


async def _seed(
    factory: async_sessionmaker[AsyncSession], email: str, title: str = "회비 이야기"
) -> tuple[dict[str, str], ChatSession, dict[str, Message]]:
    """A member with one conversation: two finished turns and one failed answer.

    대화 하나를 가진 부원: 끝난 턴 둘과 실패한 답 하나.
    """
    async with factory() as session:
        user = User(
            email=email,
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role="member",
            status="active",
            profile={},
        )
        session.add(user)
        await session.flush()
        chat = ChatSession(user_id=user.id, title=title, status="active", message_count=3, meta={})
        session.add(chat)
        await session.flush()
        rows = {
            "q1": Message(
                session_id=chat.id,
                user_id=user.id,
                role="user",
                content="회비 얼마야?",
                sequence_no=1,
                status="completed",
                meta={},
            ),
            "a1": Message(
                session_id=chat.id,
                user_id=None,
                role="assistant",
                content="학기당 **2만원**입니다 [1]",
                sequence_no=2,
                status="completed",
                meta=CITATIONS,
            ),
            "failed": Message(
                session_id=chat.id,
                user_id=None,
                role="assistant",
                content="실패한 답",
                sequence_no=3,
                status="failed",
                meta=CITATIONS,
            ),
        }
        session.add_all(rows.values())
        await session.commit()
        for row in rows.values():
            await session.refresh(row)
        await session.refresh(chat)
        token = create_access_token(user.id, user.email, user.role)
        return {"Authorization": f"Bearer {token}"}, chat, rows


def _all_xml(data: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        return "".join(archive.read(name).decode("utf-8", "ignore") for name in archive.namelist())


async def test_picked_messages_download_as_a_word_file(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, chat, rows = await _seed(factory, "member@test.local")

    response = await client.post(
        f"/sessions/{chat.id}/export",
        headers=headers,
        json={"message_ids": [str(rows["a1"].id)], "format": "docx"},
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == DOCX_MEDIA_TYPE
    assert re.fullmatch(
        r'attachment; filename="chat-\d{4}-\d{2}-\d{2}\.docx"',
        response.headers["content-disposition"],
    )
    document = _open(response.content)
    texts = _texts(document)
    assert _texts(document, "Title") == ["회비 이야기"]
    assert "학기당 2만원입니다" in texts
    # Not picked, so not in the file; and source names never leave, in any part.
    # 고르지 않았으니 파일에 없다. 자료 이름은 파일의 어느 부분으로도 나가지 않는다.
    assert "회비 얼마야?" not in texts
    everything = _all_xml(response.content)
    for secret in ("비밀자료", "3절", "example.org", "테스트", "member@test.local"):
        assert secret not in everything


async def test_whole_conversations_download_as_a_word_file(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, chat, _rows = await _seed(factory, "member@test.local")

    one = await client.post(
        "/sessions/export", headers=headers, json={"session_ids": [str(chat.id)], "format": "docx"}
    )

    assert one.status_code == 200
    assert one.headers["content-type"] == DOCX_MEDIA_TYPE
    assert re.search(r'filename="chat-\d{4}-\d{2}-\d{2}\.docx"', one.headers["content-disposition"])
    texts = _texts(_open(one.content))
    assert texts.index("회비 얼마야?") < texts.index("학기당 2만원입니다")
    assert "실패한 답" not in texts


async def test_word_export_keeps_the_export_rules(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, chat, rows = await _seed(factory, "member@test.local")
    other_headers, other_chat, other_rows = await _seed(factory, "other@test.local", "남의 대화")
    picked = {"message_ids": [str(rows["a1"].id)]}

    # A failed answer, someone else's conversation, and someone else's message: 404.
    # 실패한 답, 남의 대화, 남의 메시지는 404.
    failed = await client.post(
        f"/sessions/{chat.id}/export",
        headers=headers,
        json={"message_ids": [str(rows["failed"].id)], "format": "docx"},
    )
    foreign_chat = await client.post(
        "/sessions/export",
        headers=headers,
        json={"session_ids": [str(other_chat.id)], "format": "docx"},
    )
    foreign_message = await client.post(
        f"/sessions/{chat.id}/export",
        headers=headers,
        json={"message_ids": [str(other_rows["a1"].id)], "format": "docx"},
    )
    by_other = await client.post(
        f"/sessions/{chat.id}/export", headers=other_headers, json={**picked, "format": "docx"}
    )
    for response in (failed, foreign_chat, foreign_message, by_other):
        assert response.status_code == 404
        assert not response.content.startswith(b"PK")

    # A format that does not exist is refused, and Markdown stays the default.
    # 없는 형식은 거절하고, 기본값은 그대로 Markdown이다.
    for url, body in (
        (f"/sessions/{chat.id}/export", picked),
        ("/sessions/export", {"session_ids": [str(chat.id)]}),
    ):
        assert (
            await client.post(url, headers=headers, json={**body, "format": "txt"})
        ).status_code == 422
        default = await client.post(url, headers=headers, json=body)
        assert default.status_code == 200
        assert default.headers["content-type"].startswith("text/markdown")
        assert default.headers["content-disposition"].endswith('.md"')


async def test_word_export_uses_the_korean_date(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 23:30 UTC is already the next morning in Korea.
    # UTC 23:30은 한국에선 이미 다음 날 아침이다.
    from api.app.core.clock import KST
    from api.app.routes import sessions as sessions_mod

    morning = datetime(2026, 12, 25, 23, 30, tzinfo=UTC).astimezone(KST)
    monkeypatch.setattr(sessions_mod, "now_kst", lambda: morning)
    client, factory, _ = api_harness
    headers, chat, _rows = await _seed(factory, "member@test.local")

    response = await client.post(
        "/sessions/export", headers=headers, json={"session_ids": [str(chat.id)], "format": "docx"}
    )

    assert response.headers["content-disposition"] == 'attachment; filename="chat-2026-12-26.docx"'
    assert "내보낸 날: 2026-12-26" in _texts(_open(response.content))
