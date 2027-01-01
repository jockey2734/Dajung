"""PDF export of my conversations: the file builder, its fonts and both export
routes, over synthetic data.

내 대화의 PDF 내보내기 테스트: 파일 만들기, 글꼴, 두 내보내기 경로 (합성 데이터).
"""

from __future__ import annotations

import hashlib
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

import pymupdf
import pytest
from fontTools.ttLib import TTFont
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, User
from api.app.export_conversations import ExportTurn
from api.app.export_pdf import (
    FONT_DIR,
    HAN_RANGES,
    PAGE_MARGIN,
    PDF_MEDIA_TYPE,
    build_export_pdf,
)
from api.tests.conftest import ApiHarness

ANSWER = """# 차 우리는 법

**대홍포**(大紅袍)는 **95℃**로 우립니다 [1]. *천천히* 우리고 ~~예전 기준~~은 쓰지 않습니다.
`다관 pot`을 먼저 데웁니다. [동아리 안내](https://example.com/guide)를 보세요.

3. 다관을 데웁니다.
4. 찻잎을 넣습니다.
   - 물은 식혀서 씁니다.

- 찻잎은 그늘에 둡니다.

| 차 | 온도 |
|---|---:|
| 대홍포 | 95℃ |

> 서두르지 않습니다.

```
water = 95  # 물 온도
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

# The files as their projects published them; a changed byte would be a modified
# font under a reserved name.
# 각 프로젝트가 배포한 그대로의 파일. 한 바이트라도 바뀌면 예약된 이름을 단 수정본이 된다.
PRETENDARD_SHA256 = {
    "Regular": "6d0af5258997aec7354a6e340fc2325ba321c410ca48b3af858c8c3d6e92a324",
    "Bold": "c16b88c670d23e83fa1170c954cbc4822d3b8dad3c3cde15d798a94b43d97985",
}


def _open(data: bytes) -> Any:
    opener: Any = pymupdf
    return opener.open(stream=data, filetype="pdf")


def _build(*turns: ExportTurn, title: str = "차 이야기") -> Any:
    return _open(build_export_pdf([(title, list(turns))], "2027-01-01"))


def _text(document: Any) -> str:
    return "\n".join(page.get_text() for page in document)


def _spans(document: Any) -> list[dict[str, Any]]:
    return [
        span
        for page in document
        for block in page.get_text("dict")["blocks"]
        for line in block.get("lines", [])
        for span in line["spans"]
    ]


def _font_of(document: Any, text: str) -> str:
    fonts = {span["font"] for span in _spans(document) if text in span["text"]}
    assert len(fonts) == 1, (text, fonts)
    return str(fonts.pop())


def _font_names(document: Any) -> set[str]:
    # "ABCDEF+Pretendard Bold": the part before the plus marks a subset.
    # "ABCDEF+Pretendard Bold": 더하기 앞부분은 일부만 담았다는 표시다.
    return {font[3].split("+")[-1] for page in document for font in page.get_fonts()}


def test_title_date_and_speakers_come_in_conversation_order() -> None:
    document = _build(
        ExportTurn(True, "대홍포 어떻게 우려?"),
        ExportTurn(False, "95℃로 우립니다."),
        ExportTurn(True, "보관은?"),
        ExportTurn(False, "그늘에 둡니다."),
    )

    lines = _text(document).split("\n")
    expected = [
        "차 이야기",
        "내보낸 날: 2027-01-01",
        "나",
        "대홍포 어떻게 우려?",
        "다정 AI",
        "95℃로 우립니다.",
        "나",
        "보관은?",
        "다정 AI",
        "그늘에 둡니다.",
    ]
    assert lines[: len(expected)] == expected
    assert _font_of(document, "차 이야기") == "Pretendard Bold"
    assert {span["size"] for span in _spans(document) if span["text"] == "차 이야기"} == {20.0}


def test_my_question_goes_in_as_typed() -> None:
    document = _build(ExportTurn(True, "**굵게 아님** [1]\n둘째 줄\n\n# 제목 아님"))

    text = _text(document)
    assert "**굵게 아님** [1]\n둘째 줄\n# 제목 아님" in text
    assert _font_of(document, "굵게 아님") == "Pretendard Regular"
    assert _font_of(document, "제목 아님") == "Pretendard Regular"


def test_answer_markdown_becomes_pdf_formatting() -> None:
    document = _build(ExportTurn(False, ANSWER))

    text = _text(document)
    for mark in ("**", "~~", "`", "|", "# 차", "](", "> "):
        assert mark not in text
    assert "대홍포(大紅袍)는 95℃로 우립니다. 천천히 우리고 예전 기준은 쓰지 않습니다." in text
    # A heading inside an answer is smaller than the title and larger than the text.
    # 답 안의 제목은 문서 제목보다 작고 본문보다 크다.
    heading = [span for span in _spans(document) if span["text"] == "차 우리는 법"]
    assert [(span["font"], span["size"]) for span in heading] == [("Pretendard Bold", 13.0)]
    assert _font_of(document, "우립니다") == "Pretendard Regular"
    # Bold, in both the CommonMark form and the form left as marks next to Korean.
    # 굵게. CommonMark가 알아보는 꼴과 한글 옆에 글자로 남는 꼴 둘 다.
    assert {span["font"] for span in _spans(document) if span["text"] == "대홍포"} == {
        "Pretendard Bold",
        "Pretendard Regular",
    }
    bold = [span["text"] for span in _spans(document) if span["font"] == "Pretendard Bold"]
    assert "95℃" in bold
    # The list keeps its own numbers, and the table its cells.
    # 목록은 제 번호를 지키고, 표는 칸을 지킨다.
    assert "3. 다관을 데웁니다.\n4. 찻잎을 넣습니다." in text
    assert "물은 식혀서 씁니다." in text
    assert "차\n온도\n대홍포\n95℃" in text
    cells = [span for span in _spans(document) if span["size"] == 10.0]
    assert {span["font"] for span in cells if span["text"] == "온도"} == {"Pretendard Bold"}
    assert {span["font"] for span in cells if span["text"] == "95℃"} == {"Pretendard Regular"}
    assert "서두르지 않습니다." in text
    # Code keeps every character, spaces included; Korean in it is not dropped.
    # 코드는 빈칸까지 한 글자도 빠지지 않는다. 코드 안의 한글도 남는다.
    assert "water = 95  # 물 온도\nsecond line" in text
    assert "Mono" in _font_of(document, "second line")
    assert "다관 pot을 먼저 데웁니다." in text


def test_links_can_be_clicked_and_only_web_links_are_links() -> None:
    document = _build(
        ExportTurn(
            False,
            "[동아리 안내](https://example.com/guide)와 [안쪽 링크](/files/1),"
            " [다른 링크](ftp://example.com/x)",
        )
    )

    links = {link["uri"] for page in document for link in page.get_links()}
    assert links == {"https://example.com/guide"}
    assert "동아리 안내와 안쪽 링크, 다른 링크" in _text(document)


def test_citation_numbers_are_left_out_of_answers_only() -> None:
    document = _build(
        ExportTurn(True, "회비 [1] 알려줘"),
        ExportTurn(False, "학기당 **2만원**입니다 [1][2]. 계좌는 총무에게 [3] 묻습니다 [12]"),
        ExportTurn(False, "코드 `a[1]`은 그대로 둡니다 [2]."),
    )

    text = _text(document)
    assert "회비 [1] 알려줘" in text
    assert "학기당 2만원입니다. 계좌는 총무에게 묻습니다" in text
    assert "코드 a[1]은 그대로 둡니다." in text
    assert text.count("[1]") == 2
    assert "[2]" not in text and "[3]" not in text and "[12]" not in text


def test_han_characters_are_drawn_in_noto_and_the_rest_in_pretendard() -> None:
    document = _build(
        ExportTurn(True, "武夷岩茶 알려줘"),
        ExportTurn(False, "**大紅袍**는 무이암차(武夷岩茶)입니다.\n\n```\n# 한글 茶\n```\n"),
    )

    assert _font_of(document, "武夷岩茶") == "Noto Sans KR Han Regular"
    assert _font_of(document, "大紅袍") == "Noto Sans KR Han Bold"
    assert _font_of(document, "무이암차") == "Pretendard Regular"
    assert _font_of(document, "茶") == "Noto Sans KR Han Regular"
    # Nothing falls through to the layout engine's own CJK font.
    # 조판 엔진에 딸린 한중일 글꼴로 넘어간 글자가 없다.
    names = _font_names(document)
    assert {name for name in names if "Mono" not in name} == {
        "Pretendard Regular",
        "Pretendard Bold",
        "Noto Sans KR Han Regular",
        "Noto Sans KR Han Bold",
    }
    assert not any("Droid" in name for name in names)


def test_text_copies_back_out_as_it_was_written() -> None:
    line = "시간은 10:30, 날짜는 2027-01-01, 범위 1~2, 3-4명: 끝. a-b (c) x->y 1/2 100% 5×3"
    document = _build(
        ExportTurn(True, line),
        # U+00A0, a compatibility ideograph and decomposed Hangul, as pasted text has.
        # 붙여 넣은 글에 있는 U+00A0, 호환 한자, 풀린 한글.
        ExportTurn(False, f"**{line}**\n\n띄어\u00a0쓰기 \uf914 \u1112\u1161\u11ab"),
        title="차: 이야기 - 1:2",
    )

    text = _text(document)
    assert text.replace("\n", " ").count(line) == 2
    assert "차: 이야기 - 1:2\n내보낸 날: 2027-01-01\n" in text
    assert "띄어 쓰기 \u6a02 \ud55c" in text
    assert "\u00a0" not in text and "\uf914" not in text
    assert _font_of(document, "\u6a02") == "Noto Sans KR Han Regular"


def test_characters_a_pdf_cannot_hold_are_dropped() -> None:
    document = _build(
        ExportTurn(True, "질문\x00\x0b입니다"), ExportTurn(False, "답\x07\ufffe입니다")
    )

    text = _text(document)
    assert "질문입니다" in text
    assert "답입니다" in text


def test_nothing_is_drawn_outside_the_page_margins() -> None:
    address = "https://example.com/" + "/".join(["very-long-path"] * 14) + "/index.html"
    header = "| " + " | ".join(f"항목이름{i}" for i in range(14)) + " |"
    rule = "|" + "---|" * 14
    row = "| " + " | ".join("값이조금긴칸" for _ in range(14)) + " |"
    document = _build(
        ExportTurn(True, f"주소 {address} 봐 줘. " + "가" * 200),
        ExportTurn(False, f"주소는 {address} 입니다.\n\n{header}\n{rule}\n{row}\n\n`{'x' * 150}`"),
    )

    assert address in _text(document).replace("\n", "")
    for page in document:
        for span in (s for s in _spans([page]) if s["text"].strip()):
            left, _top, right, _bottom = span["bbox"]
            # A run with nowhere to break is cut one character late, so the right
            # edge is allowed that much; the margin itself is ten times wider.
            # 끊을 데가 없는 글은 한 글자 늦게 잘린다. 그래서 오른쪽은 그만큼 봐준다.
            # 여백은 그 열 배쯤 된다.
            assert left >= PAGE_MARGIN - 1, span
            assert right <= page.rect.width - PAGE_MARGIN + 6, span


def test_a_table_that_fits_the_page_breaks_lines_between_words_only() -> None:
    rows = [
        "원두 | 산지 | 가공 | 로스팅 | 향미 | 추출 | 물 온도 | 분쇄도 | 메모",
        "---|---|---|---|---|---|---|---|---",
        "에티오피아 예가체프 | 에티오피아 | 워시드 | 라이트 | 꽃향, 레몬, 홍차 | 핸드드립 | 92℃"
        " | 중간보다 조금 가늘게 | 산미가 밝아서 처음 마시는 분에게 좋음",
        "과테말라 안티구아 | 과테말라 | 내추럴 | 미디엄 다크 | 초콜릿, 스모키 | 프렌치프레스 | 94℃"
        " | 굵게 | 묵직한 맛",
    ]
    document = _build(ExportTurn(False, "\n".join(f"| {row} |" for row in rows)))

    written = {word for row in rows for word in row.replace("|", " ").split()}
    drawn = [span["text"] for span in _spans(document) if span["size"] == 10.0]
    # Nine columns do not fit on one line each, so cells wrap, and never inside a word.
    # 아홉 칸은 한 줄씩으로는 들어가지 않아 칸 안에서 줄이 바뀐다. 단어 안에서는 안 바뀐다.
    assert len(drawn) > 9 * 3
    for text in drawn:
        assert set(text.split()) <= written, text


def _shaded(page: Any, colour: tuple[float, float, float]) -> list[Any]:
    return [
        drawing["rect"]
        for drawing in page.get_drawings()
        if drawing.get("fill")
        and max(abs(a - b) for a, b in zip(drawing["fill"], colour, strict=True)) < 0.008
    ]


def test_shading_sits_under_its_header_row_and_code_block_and_nowhere_else() -> None:
    filler = "\n\n".join(f"채우는 문단 {index}입니다." for index in range(90))
    table = "| 횟수 | 시간 |\n|---|---|\n| 첫째 | 10초 |\n"
    document = _build(ExportTurn(False, f"{table}\n```\nwater = 95\n```\n\n{filler}"))
    header_fill = (0xF4 / 255, 0xE9 / 255, 0xD4 / 255)
    code_fill = (0xF4 / 255, 0xF4 / 255, 0xF4 / 255)

    assert len(document) > 2
    first = document[0]
    (header_box,) = _shaded(first, header_fill)
    (code_box,) = _shaded(first, code_fill)
    where = {span["text"].strip(): span["bbox"] for span in _spans([first])}
    for cell in ("횟수", "시간"):
        assert header_box.contains(where[cell])
    assert not header_box.contains(where["첫째"])
    assert code_box.contains(where["water = 95"])
    # The layout engine repeats a background on every later page, so the export
    # paints its own; a stray bar on a later page means that came back.
    # 조판 엔진은 배경을 뒤쪽 모든 쪽에 되풀이해 그린다. 그래서 내보내기가 직접 칠한다.
    # 뒤쪽에 엉뚱한 띠가 있으면 그 문제가 돌아온 것이다.
    for page in list(document)[1:]:
        assert [drawing for drawing in page.get_drawings() if drawing.get("fill")] == []


def test_a_long_conversation_is_numbered_page_by_page_and_stays_small() -> None:
    turns: list[ExportTurn] = []
    for index in range(40):
        turns.append(ExportTurn(True, f"{index + 1}번째로 묻습니다. 대홍포는 어떻게 우려?"))
        turns.append(ExportTurn(False, ANSWER))
    data = build_export_pdf([("긴 대화", turns)], "2027-01-01")
    document = _open(data)

    assert len(document) > 10
    for number, page in enumerate(document, start=1):
        footer = page.get_text(clip=(0, page.rect.height - 60, page.rect.width, page.rect.height))
        assert footer.strip() == str(number)
        assert page.rect.width == pytest.approx(595, abs=1)
        assert page.rect.height == pytest.approx(842, abs=1)
    text = _text(document)
    assert text.count("40번째로 묻습니다.") == 1
    assert text.count("서두르지 않습니다.") == 40
    # Only the glyphs in use are kept: the four font files alone are about 11 MB.
    # 쓴 글자만 담는다. 글꼴 파일 넷만 해도 11MB쯤이다.
    assert len(data) < 600_000
    assert len(build_export_pdf([("짧은 대화", turns[:2])], "2027-01-01")) < 200_000


@pytest.mark.parametrize(
    ("block", "token", "shift"),
    [
        (
            "<blockquote><p>서두르지 않습니다.</p><p>둘째 문단입니다.</p></blockquote>",
            "둘째 문단",
            15.0,
        ),
        (
            "<blockquote><p>서두르지 않습니다.</p><p>둘째 문단입니다.</p></blockquote>",
            "둘째 문단",
            21.0,
        ),
        (
            "<table><tr><th>차</th></tr><tr><td>대홍포</td></tr><tr><td>철관음</td></tr></table>",
            "철관음",
            6.0,
        ),
        ("<hr>", "채우는 문단", 17.5),
        ("<hr>", "채우는 문단", 25.5),
        (
            '<ol start="3"><li>다관을 데웁니다.<ul><li>물</li></ul></li>'
            "<li>찻잎을 넣습니다.</li></ol>",
            "찻잎을",
            19.5,
        ),
    ],
)
def test_no_page_goes_missing_where_the_layout_engine_runs_past_a_page(
    block: str, token: str, shift: float
) -> None:
    # At these break positions the engine laid a second page below the first, off the
    # paper, and a page of the conversation was missing from the file.
    # 이 자리들에서 쪽이 갈리면 엔진이 첫 쪽 아래, 종이 밖에 둘째 쪽을 앉혀서 대화 한 쪽이
    # 파일에서 빠졌다.
    from api.app.export_pdf import FOOTER_MARGIN, _compose

    paragraph = "<p>채우는 문단입니다. 대홍포는 무이암차의 하나입니다.</p>"
    body = f'<h1>제목</h1><div style="padding-top:{shift}pt"></div>' + (paragraph + block) * 60

    document = _compose(body)

    assert sum(page.get_text().count(token) for page in document) == 60
    for page in document:
        for span in _spans([page]):
            assert span["bbox"][3] <= page.rect.height - FOOTER_MARGIN + 3, span


def test_several_conversations_each_start_on_a_new_page() -> None:
    data = build_export_pdf(
        [
            ("첫 대화", [ExportTurn(True, "하나")]),
            ("둘째 대화", [ExportTurn(True, "둘")]),
            ("", [ExportTurn(True, "셋")]),
        ],
        "2027-01-01",
    )
    document = _open(data)

    assert len(document) == 3
    firsts = [page.get_text().split("\n")[:2] for page in document]
    assert firsts[0] == ["첫 대화", "내보낸 날: 2027-01-01"]
    assert firsts[1] == ["둘째 대화", "내보낸 날: 2027-01-01"]
    assert firsts[2][1] == "내보낸 날: 2027-01-01"
    assert document.metadata["title"] == "다정 AI 대화"


def test_file_properties_name_the_export_not_a_person() -> None:
    document = _build(ExportTurn(True, "하나"))

    properties = document.metadata
    assert properties["title"] == "차 이야기"
    assert properties["author"] == "다정 AI"
    assert properties["creator"] == "다정 AI"
    assert properties["producer"] == "다정 AI"
    assert properties["subject"] == ""
    assert properties["keywords"] == ""
    assert properties["creationDate"] == "D:20270101000000+09'00'"
    assert properties["modDate"] == "D:20270101000000+09'00'"


def test_files_built_at_the_same_time_are_all_whole() -> None:
    # Exports run in worker threads, and the layout engine is not thread-safe.
    # 내보내기는 작업 스레드에서 돌고, 조판 엔진은 스레드에 안전하지 않다.
    def build(index: int) -> bytes:
        turns = [ExportTurn(True, f"{index}번 질문"), ExportTurn(False, ANSWER)]
        return build_export_pdf([(f"대화 {index}", turns)], "2027-01-01")

    with ThreadPoolExecutor(max_workers=4) as pool:
        files = list(pool.map(build, range(8)))

    for index, data in enumerate(files):
        text = _text(_open(data))
        assert text.startswith(f"대화 {index}\n")
        assert f"{index}번 질문" in text
        assert "서두르지 않습니다." in text


# ── Fonts ───────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("weight", ["Regular", "Bold"])
def test_pretendard_is_the_published_file(weight: str) -> None:
    data = (FONT_DIR / f"Pretendard-{weight}.ttf").read_bytes()

    assert hashlib.sha256(data).hexdigest() == PRETENDARD_SHA256[weight]


@pytest.mark.parametrize("weight", ["Regular", "Bold"])
def test_noto_holds_han_characters_only_under_its_own_name(weight: str) -> None:
    font = TTFont(FONT_DIR / f"NotoSansKR-Han-{weight}.ttf")

    codes = set(font.getBestCmap())
    assert codes
    assert all(any(first <= code <= last for first, last in HAN_RANGES) for code in codes)
    for sample in "大紅袍武夷岩茶樂々〇":
        assert ord(sample) in codes
    names = {str(record) for record in font["name"].names if record.nameID in (1, 4, 16)}
    assert names
    assert all("Noto Sans KR Han" in name for name in names)


def test_the_fonts_come_with_their_licences() -> None:
    for name in ("Pretendard-LICENSE.txt", "NotoSansKR-OFL.txt"):
        assert "SIL OPEN FONT LICENSE" in (FONT_DIR / name).read_text(encoding="utf-8").upper()
    assert (FONT_DIR / "README.md").is_file()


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


async def test_picked_messages_download_as_a_pdf_file(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, chat, rows = await _seed(factory, "member@test.local")

    response = await client.post(
        f"/sessions/{chat.id}/export",
        headers=headers,
        json={"message_ids": [str(rows["a1"].id)], "format": "pdf"},
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == PDF_MEDIA_TYPE
    assert re.fullmatch(
        r'attachment; filename="chat-\d{4}-\d{2}-\d{2}\.pdf"',
        response.headers["content-disposition"],
    )
    assert response.content.startswith(b"%PDF-")
    document = _open(response.content)
    text = _text(document)
    assert text.startswith("회비 이야기\n")
    assert "학기당 2만원입니다" in text
    # Not picked, so not in the file; and source names never leave, in the pages or
    # in the file properties.
    # 고르지 않았으니 파일에 없다. 자료 이름은 쪽으로도 파일 속성으로도 나가지 않는다.
    assert "회비 얼마야?" not in text
    everything = text + " ".join(str(value) for value in document.metadata.values())
    for secret in ("비밀자료", "3절", "example.org", "테스트", "member@test.local"):
        assert secret not in everything
        assert secret.encode() not in response.content


async def test_whole_conversations_download_as_a_pdf_file(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, chat, _rows = await _seed(factory, "member@test.local")

    one = await client.post(
        "/sessions/export", headers=headers, json={"session_ids": [str(chat.id)], "format": "pdf"}
    )

    assert one.status_code == 200
    assert one.headers["content-type"] == PDF_MEDIA_TYPE
    assert re.search(r'filename="chat-\d{4}-\d{2}-\d{2}\.pdf"', one.headers["content-disposition"])
    text = _text(_open(one.content))
    assert text.index("회비 얼마야?") < text.index("학기당 2만원입니다")
    assert "실패한 답" not in text


async def test_pdf_export_keeps_the_export_rules(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, chat, rows = await _seed(factory, "member@test.local")
    other_headers, other_chat, other_rows = await _seed(factory, "other@test.local", "남의 대화")
    picked = {"message_ids": [str(rows["a1"].id)]}

    # A failed answer, someone else's conversation, and someone else's message: 404.
    # 실패한 답, 남의 대화, 남의 메시지는 404.
    failed = await client.post(
        f"/sessions/{chat.id}/export",
        headers=headers,
        json={"message_ids": [str(rows["failed"].id)], "format": "pdf"},
    )
    foreign_chat = await client.post(
        "/sessions/export",
        headers=headers,
        json={"session_ids": [str(other_chat.id)], "format": "pdf"},
    )
    foreign_message = await client.post(
        f"/sessions/{chat.id}/export",
        headers=headers,
        json={"message_ids": [str(other_rows["a1"].id)], "format": "pdf"},
    )
    by_other = await client.post(
        f"/sessions/{chat.id}/export", headers=other_headers, json={**picked, "format": "pdf"}
    )
    for response in (failed, foreign_chat, foreign_message, by_other):
        assert response.status_code == 404
        assert not response.content.startswith(b"%PDF")


async def test_pdf_export_uses_the_korean_date(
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
        "/sessions/export", headers=headers, json={"session_ids": [str(chat.id)], "format": "pdf"}
    )

    assert response.headers["content-disposition"] == 'attachment; filename="chat-2026-12-26.pdf"'
    document = _open(response.content)
    assert "내보낸 날: 2026-12-26" in _text(document)
    assert document.metadata["creationDate"].startswith("D:20261226")
