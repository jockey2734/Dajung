"""PDF export for a person's own conversations (운하 결정 2027-01-01).

내 대화의 PDF 내보내기 (운하 결정 2027-01-01).

The file reads like the Word export: title, export date, then my and AI turns, with
no source names and no citation numbers. An answer's Markdown becomes HTML, PyMuPDF
lays it out on A4 pages, and only the glyphs that were used stay in the file. The
text is Pretendard; Han characters, which Pretendard does not have, are drawn in
Noto Sans KR (운하 2027-01-01). Both fonts live in `api/app/fonts/`.

파일은 Word 내보내기와 같게 읽힌다: 제목, 내보낸 날, 그다음 나와 AI의 턴. 자료 이름과
인용 번호는 없다. 답의 Markdown을 HTML로 바꾸고, PyMuPDF가 A4 쪽에 앉히고, 쓴 글자만
파일에 남긴다. 글은 Pretendard로 그리고, Pretendard에 없는 한자는 Noto Sans KR로 그린다
(운하 2027-01-01). 두 글꼴은 `api/app/fonts/`에 있다.
"""

from __future__ import annotations

import html
import io
import re
import threading
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass, replace
from functools import lru_cache
from pathlib import Path
from typing import Any

import pymupdf
from fontTools.ttLib import TTFont
from markdown_it.tree import SyntaxTreeNode

from api.app.export_conversations import ExportTurn, conversation_title
from api.app.export_markup import (
    answer_parser,
    answer_tree,
    clean_text,
    inline_children,
    is_web_link,
    loose_emphasis,
    without_citations,
)

PDF_MEDIA_TYPE = "application/pdf"
AUTHOR = "다정 AI"
FONT_DIR = Path(__file__).parent / "fonts"

# The Han characters drawn in Noto Sans KR: 々〆〇, Extension A, and the unified
# ideographs. `scripts/build_pdf_fonts.py` keeps exactly these in the Noto files.
# Compatibility ideographs are not here: they are turned into unified ones first.
# Noto Sans KR로 그리는 한자: 々〆〇, 확장 A, 통합 한자. `scripts/build_pdf_fonts.py`가
# Noto 파일에 딱 이 글자들만 남긴다. 호환 한자는 여기 없다. 먼저 통합 한자로 바꾼다.
HAN_RANGES = ((0x3005, 0x3007), (0x3400, 0x4DBF), (0x4E00, 0x9FFF))
_HAN = re.compile("([" + "".join(f"{chr(first)}-{chr(last)}" for first, last in HAN_RANGES) + "]+)")
_NON_ASCII = re.compile(r"([^\x00-\x7f]+)")

# A word longer than this may break anywhere; a shorter one stays on one line.
# 이보다 긴 단어는 아무 데서나 줄이 바뀌어도 된다. 짧은 단어는 한 줄에 둔다.
LONG_WORD = 30
# Table text size in points, and what one column takes besides its text: the padding
# on both sides and a border. They match the `th, td` rule in the style sheet.
# 표 글자 크기(pt)와, 칸 하나가 글 말고 차지하는 너비: 양쪽 여백과 테두리. 스타일의
# `th, td` 규칙과 맞춘 값이다.
TABLE_FONT_SIZE = 10.0
COLUMN_EXTRA = 12.5

# Shading is not given to the layout as a background: it drew every background again
# on all the later pages, as stray bars. A shaded box gets a border in a colour of
# its own instead, and the fill is painted under the page wherever that border is.
# 음영은 조판에 배경으로 주지 않는다. 배경마다 뒤쪽 모든 쪽에 다시 그려져서 엉뚱한 띠가
# 생겼다. 대신 음영이 들어갈 상자에 그 상자만의 테두리 색을 주고, 그 테두리가 있는
# 자리마다 쪽 밑에 색을 칠한다.
_SHADES = (
    # (border colour in the style sheet, fill painted under it)
    # (스타일에 적은 테두리 색, 그 밑에 칠하는 색)
    ("#b8b0a0", "#f4e9d4"),  # table header row / 표 머리 줄
    ("#e4e4e4", "#f4f4f4"),  # code block / 코드 블록
)

PAGE_MARGIN = 62
# The layout engine sometimes fails to stop at the bottom of a page: it lays a whole
# second page below the first, off the paper, and that content is gone from the
# file. It reports a filled height about one page too tall when it does; a normal
# page is at most a table row over. The page is then laid out again in a slightly
# shorter box, which moves the break and lets the engine stop.
# 조판 엔진은 가끔 쪽 끝에서 멈추지 못한다. 첫 쪽 아래, 종이 밖에 둘째 쪽을 통째로
# 앉혀서 그 내용이 파일에서 사라진다. 그럴 때는 채운 높이를 한 쪽쯤 더 크게 알려 준다.
# 보통 쪽은 커 봐야 표 한 줄만큼 넘는다. 그러면 그 쪽을 조금 짧은 상자에 다시 앉힌다.
# 쪽이 갈리는 자리가 옮겨져서 엔진이 제대로 멈춘다.
RUNAWAY = 100.0
PLACE_STEP = 3.0
PLACE_TRIES = 40
FOOTER_MARGIN = 70
PAGE_NUMBER_BASELINE = 36
MUTED_RGB = (0.47, 0.43, 0.40)

# The same colours and sizes as the Word file.
# Word 파일과 같은 색과 크기.
_CSS = """
@font-face {font-family: body; src: url(body-Regular.ttf);}
@font-face {font-family: body; src: url(body-Bold.ttf); font-weight: bold;}
@font-face {font-family: han; src: url(han-Regular.ttf);}
@font-face {font-family: han; src: url(han-Bold.ttf); font-weight: bold;}
body {font-family: body; font-size: 10.5pt; line-height: 1.5; color: #222222;}
.han {font-family: han;}
.k {font-family: body;}
.w {white-space: nowrap;}
h1 {font-size: 20pt; margin-top: 0; margin-bottom: 2pt;}
h1.next {page-break-before: always;}
.meta {font-size: 9pt; color: #776e66; margin-top: 0; margin-bottom: 6pt;
  padding-bottom: 4pt; border-bottom: 0.75pt solid #d9cfc4;}
h2 {font-size: 12pt; color: #422a1e; margin-top: 14pt; margin-bottom: 4pt;}
h3 {font-size: 13pt; margin-top: 12pt; margin-bottom: 4pt;}
h4 {font-size: 11.5pt; margin-top: 10pt; margin-bottom: 3pt;}
h5 {font-size: 10.5pt; margin-top: 8pt; margin-bottom: 2pt;}
p {margin-top: 0; margin-bottom: 6pt;}
ol, ul {margin-top: 0; margin-bottom: 6pt; padding-left: 18pt;}
li {margin-top: 0; margin-bottom: 2pt;}
table {border-collapse: collapse; margin-top: 2pt; margin-bottom: 8pt;}
th, td {border: 0.5pt solid #b8b0a6; padding: 3pt 6pt; font-size: 10pt;}
th {border: 0.5pt solid #b8b0a0; font-weight: bold;}
.r {text-align: right;}
.c {text-align: center;}
blockquote {color: #776e66; margin-left: 0; margin-top: 0; margin-bottom: 6pt;
  padding-left: 10pt; border-left: 1.5pt solid #d9cfc4;}
hr {border: none; border-top: 0.75pt solid #d9cfc4; margin-top: 8pt; margin-bottom: 8pt;}
pre {white-space: pre-wrap; font-family: monospace; font-size: 8.5pt;
  border: 0.5pt solid #e4e4e4; padding: 6pt; margin-top: 0; margin-bottom: 6pt;}
code {font-family: monospace; font-size: 9.5pt;}
.l {color: #422a1e;}
"""

# PyMuPDF is not safe to drive from two threads at once, and exports run in worker
# threads, so one PDF is laid out at a time. A page takes a fraction of a second.
# PyMuPDF는 두 스레드에서 동시에 쓰면 안전하지 않고 내보내기는 작업 스레드에서 돈다.
# 그래서 PDF는 한 번에 하나만 만든다. 한 쪽에 1초도 걸리지 않는다.
_BUILD_LOCK = threading.Lock()


@dataclass(frozen=True)
class _Look:
    """Character formatting carried down through nested inline marks.

    겹친 인라인 표시를 따라 내려가는 글자 서식.
    """

    bold: bool = False
    italic: bool = False
    strike: bool = False
    code: bool = False
    href: str = ""


_Piece = tuple[str, _Look]
_PLAIN = _Look()


@lru_cache(maxsize=1)
def _fonts() -> dict[str, bytes]:
    """The four font files as the layout reads them, loaded once.

    조판이 읽는 글꼴 파일 넷. 한 번만 읽는다.
    """
    fonts: dict[str, bytes] = {}
    for weight in ("Regular", "Bold"):
        # Pretendard's space glyph also answers to U+00A0, and text copied from the
        # PDF then came out with that code for every space. The repository keeps the
        # original file (its name is reserved); the changes are made in memory.
        # Pretendard의 빈칸 글리프는 U+00A0에도 붙어 있어서, PDF에서 복사한 글의 띄어쓰기가
        # 모두 그 코드로 나왔다. 저장소에는 원본 파일을 두고(이름이 예약돼 있다), 고치는 것은
        # 메모리에서만 한다.
        font = TTFont(FONT_DIR / f"Pretendard-{weight}.ttf")
        for table in font["cmap"].tables:
            table.cmap.pop(0xA0, None)
        # Its substitution rules swap a colon or hyphen next to a digit for a raised
        # variant that has no character code, and "2027-01-01" was then copied out of
        # the PDF as other characters. Without the rules every glyph is the plain one.
        # 이 글꼴의 대체 규칙은 숫자 옆의 쌍점과 붙임표를 문자 코드가 없는 높인 글리프로
        # 바꾼다. 그래서 PDF에서 "2027-01-01"을 복사하면 다른 글자가 나왔다. 규칙을 빼면
        # 모든 글리프가 보통 글리프다.
        del font["GSUB"]
        buffer = io.BytesIO()
        font.save(buffer)
        fonts[f"body-{weight}.ttf"] = buffer.getvalue()
        fonts[f"han-{weight}.ttf"] = (FONT_DIR / f"NotoSansKR-Han-{weight}.ttf").read_bytes()
    return fonts


def _readable(text: str) -> str:
    """Text as the fonts can draw it and a reader can copy it back.

    글꼴이 그릴 수 있고, 읽는 사람이 다시 복사할 수 있는 글로 바꾼다.
    """
    # NFC joins decomposed Hangul and turns compatibility ideographs into unified
    # ones, which is where the Noto file has them. U+00A0 becomes a plain space.
    # NFC는 풀린 한글을 합치고 호환 한자를 통합 한자로 바꾼다. Noto 파일에는 통합 한자만
    # 있다. U+00A0은 보통 빈칸으로 바꾼다.
    return unicodedata.normalize("NFC", clean_text(text)).replace("\u00a0", " ")


def _glyphs(text: str, *, code: bool = False) -> str:
    """Escaped text with every run of Han characters marked for the Han font.

    HTML로 escape한 글. 한자가 이어진 곳마다 한자 글꼴을 쓰라고 표시한다.
    """
    if not code:
        return _HAN.sub(r'<span class="han">\1</span>', html.escape(text, quote=False))
    # The code font has Latin only, so anything else in code is drawn in the text font.
    # 코드 글꼴에는 영문만 있어서, 코드 안의 다른 글자는 본문 글꼴로 그린다.
    parts = _NON_ASCII.split(text)
    return "".join(
        f'<span class="k">{_glyphs(part)}</span>' if index % 2 else html.escape(part, quote=False)
        for index, part in enumerate(parts)
    )


def _fragment(text: str, look: _Look) -> str:
    out = _glyphs(text, code=look.code)
    if look.code:
        out = f"<code>{out}</code>"
    if look.strike:
        out = f"<s>{out}</s>"
    if look.italic:
        out = f"<em>{out}</em>"
    if look.bold:
        out = f"<strong>{out}</strong>"
    if look.href:
        # The colour sits on a span inside: on the link itself the layout keeps blue.
        # 색은 안쪽 span에 준다. 링크 자체에 주면 조판이 파란색을 그대로 둔다.
        out = f'<a href="{html.escape(look.href, quote=True)}"><span class="l">{out}</span></a>'
    return out


def _pieces(nodes: Sequence[SyntaxTreeNode], look: _Look) -> list[_Piece]:
    """An inline tree as a flat run of (text, formatting), in reading order.

    인라인 트리를 읽는 순서대로 (글, 서식)의 한 줄로 편다.
    """
    out: list[_Piece] = []
    for node in nodes:
        kind = node.type
        if kind == "text":
            for text, bold, strike in loose_emphasis(without_citations(node.content)):
                piece = replace(look, bold=look.bold or bold, strike=look.strike or strike)
                out.append((text, piece))
        elif kind == "strong":
            out.extend(_pieces(node.children, replace(look, bold=True)))
        elif kind == "em":
            out.extend(_pieces(node.children, replace(look, italic=True)))
        elif kind == "s":
            out.extend(_pieces(node.children, replace(look, strike=True)))
        elif kind == "code_inline":
            out.append((node.content, replace(look, code=True)))
        elif kind == "softbreak":
            out.append((" ", look))
        elif kind == "hardbreak":
            out.append(("\n", look))
        elif kind == "link":
            href = str(node.attrs.get("href", ""))
            inside = replace(look, href=href) if not look.href and is_web_link(href) else look
            out.extend(_pieces(node.children, inside))
        elif node.content:
            # An image keeps its description; anything else keeps its text.
            # 그림은 설명 글을 남기고, 그 밖의 것은 글자를 남긴다.
            out.append((node.content, look))
    return out


def _words(pieces: Sequence[_Piece], *, whole_words: bool = True) -> str:
    """Pieces as HTML where a word, with all its formatting, is one unbreakable box.

    조각들을 HTML로 쓴다. 단어 하나는 서식이 섞여 있어도 줄이 갈리지 않는 한 덩어리다.
    """
    # The layout breaks Korean between any two characters, so "대홍포 / 는" would be
    # split; CSS `word-break: keep-all` is not honoured. Each space-separated word is
    # wrapped so the line can only turn at the spaces.
    # 조판은 한글을 아무 글자 사이에서나 끊어서 "대홍포 / 는"처럼 갈린다. CSS
    # `word-break: keep-all`은 먹지 않는다. 띄어쓰기로 나뉜 단어마다 감싸서 빈칸에서만
    # 줄이 바뀌게 한다.
    out: list[str] = []
    word: list[_Piece] = []

    def flush() -> None:
        if not word:
            return
        body = "".join(_fragment(text, look) for text, look in word)
        short = sum(len(text) for text, _ in word) <= LONG_WORD
        out.append(f'<span class="w">{body}</span>' if whole_words and short else body)
        word.clear()

    for text, look in pieces:
        for token in re.split(r"(\s+)", text):
            if not token:
                continue
            if not token.isspace():
                word.append((token, look))
                continue
            flush()
            out.append("<br>" if "\n" in token else _fragment(" ", look))
    flush()
    return "".join(out)


def _inline(node: SyntaxTreeNode, *, whole_words: bool = True) -> str:
    return _words(_pieces(inline_children(node), _PLAIN), whole_words=whole_words)


@lru_cache(maxsize=1)
def _ruler() -> Any:
    mupdf: Any = pymupdf
    return mupdf.Font(fontbuffer=_fonts()["body-Bold.ttf"])


def _word_width(word: str) -> float:
    """How wide a word is in a table cell, in points, measured in the bold face.

    표 칸 안에서 단어 하나의 너비(pt). 굵은 글씨로 잰다.
    """
    ruler = _ruler()
    # A character the text font lacks (Han, a symbol) is counted as a full square.
    # 본문 글꼴에 없는 글자(한자, 기호)는 정사각형 한 칸으로 센다.
    ems = sum(
        ruler.glyph_advance(ord(char)) if ruler.has_glyph(ord(char)) else 1.0 for char in word
    )
    return float(ems) * TABLE_FONT_SIZE


def _table(node: SyntaxTreeNode) -> str:
    rows = [row for section in node.children for row in section.children]
    # Whole words only while the table still fits the page: a wide table that could
    # not wrap inside its cells would run off the right edge.
    # 표가 쪽 안에 들어갈 때만 단어를 통째로 둔다. 칸 안에서 줄을 못 바꾸는 넓은 표는
    # 오른쪽 밖으로 나간다.
    widest: dict[int, float] = {}
    for row in rows:
        for index, cell in enumerate(row.children):
            text = "".join(piece for piece, _ in _pieces(inline_children(cell), _PLAIN))
            words = [word for word in text.split() if len(word) <= LONG_WORD]
            longest = max((_word_width(word) for word in words), default=0.0)
            widest[index] = max(widest.get(index, 0.0), longest)
    room = pymupdf.paper_rect("a4").width - 2 * PAGE_MARGIN
    whole_words = sum(widest.values()) + COLUMN_EXTRA * len(widest) <= room

    out = ["<table>"]
    for row in rows:
        out.append("<tr>")
        for cell in row.children:
            tag = "th" if cell.type == "th" else "td"
            align = str(cell.attrs.get("style", ""))
            side = ' class="r"' if "right" in align else ' class="c"' if "center" in align else ""
            out.append(f"<{tag}{side}>{_inline(cell, whole_words=whole_words)}</{tag}>")
        out.append("</tr>")
    out.append("</table>")
    return "".join(out)


def _item(node: SyntaxTreeNode) -> str:
    # The first paragraph sits on the marker's line, so it goes in without a <p>.
    # 첫 문단은 목록 표시와 같은 줄에 놓이므로 <p> 없이 넣는다.
    children = list(node.children)
    first = ""
    if children and children[0].type == "paragraph":
        first = _inline(children[0])
        children = children[1:]
    return f"<li>{first}{_blocks(children)}</li>"


def _blocks(nodes: Sequence[SyntaxTreeNode]) -> str:
    out: list[str] = []
    for node in nodes:
        kind = node.type
        if kind == "paragraph":
            out.append(f"<p>{_inline(node)}</p>")
        elif kind == "heading":
            # h1 is the title and h2 the speaker; an answer's headings start at h3.
            # h1은 제목, h2는 말한 사람이다. 답 안의 제목은 h3부터다.
            level = min(int(node.tag[1:]) + 2, 5)
            out.append(f"<h{level}>{_inline(node)}</h{level}>")
        elif kind == "bullet_list":
            out.append("<ul>" + "".join(_item(item) for item in node.children) + "</ul>")
        elif kind == "ordered_list":
            start = int(node.attrs.get("start", 1))
            items = "".join(_item(item) for item in node.children)
            out.append(f'<ol start="{start}">{items}</ol>')
        elif kind in ("fence", "code_block"):
            out.append("<pre>" + _glyphs(node.content.rstrip("\n"), code=True) + "</pre>")
        elif kind == "blockquote":
            out.append("<blockquote>" + _blocks(node.children) + "</blockquote>")
        elif kind == "table":
            out.append(_table(node))
        elif kind == "hr":
            out.append("<hr>")
        elif node.content:
            out.append(f"<p>{_words([(node.content, _PLAIN)])}</p>")
    return "".join(out)


def _typed(text: str) -> str:
    """My own turn: blank lines split paragraphs, single line ends stay line ends.

    내 턴: 빈 줄은 문단을 나누고, 줄바꿈은 줄바꿈으로 남는다.
    """
    out: list[str] = []
    for block in re.split(r"\n[ \t]*\n+", _readable(text)):
        if not block.strip():
            continue
        pieces: list[_Piece] = []
        for index, line in enumerate(block.strip("\n").split("\n")):
            if index:
                pieces.append(("\n", _PLAIN))
            pieces.append((line, _PLAIN))
        out.append(f"<p>{_words(pieces)}</p>")
    return "".join(out)


def _conversation_html(
    title: str, turns: Sequence[ExportTurn], exported_on: str, *, first: bool
) -> str:
    parser = answer_parser()
    heading = _words([(_readable(conversation_title(title)), _PLAIN)])
    out = [
        f"<h1>{heading}</h1>" if first else f'<h1 class="next">{heading}</h1>',
        f'<p class="meta">내보낸 날: {html.escape(exported_on)}</p>',
    ]
    for turn in turns:
        out.append(f"<h2>{'나' if turn.mine else AUTHOR}</h2>")
        if turn.mine:
            out.append(_typed(turn.text))
        else:
            out.append(_blocks(answer_tree(parser, _readable(turn.text)).children))
    return "".join(out)


def _rgb(colour: str) -> tuple[float, float, float]:
    return (int(colour[1:3], 16) / 255, int(colour[3:5], 16) / 255, int(colour[5:7], 16) / 255)


def _shade(sheet: Any) -> None:
    """Paint the fill under every box whose border carries a shading colour.

    음영 색 테두리를 가진 상자마다 그 밑에 색을 칠한다.
    """
    mupdf: Any = pymupdf
    drawings = [drawing for drawing in sheet.get_drawings() if drawing.get("fill")]
    for border, fill in _SHADES:
        wanted = _rgb(border)
        boxes: list[Any] = []
        for drawing in drawings:
            if max(abs(a - b) for a, b in zip(drawing["fill"], wanted, strict=True)) > 0.008:
                continue
            # Border pieces that touch belong to one box: the cells of a header row
            # share their sides, and a code block is a single frame.
            # 맞닿은 테두리 조각은 한 상자다. 머리 줄의 칸들은 변을 같이 쓰고, 코드 블록은
            # 테두리 하나다.
            piece = mupdf.Rect(drawing["rect"])
            reach = piece + (-0.5, -0.5, 0.5, 0.5)
            for box in [box for box in boxes if box.intersects(reach)]:
                boxes.remove(box)
                piece |= box
            boxes.append(piece)
        for box in boxes:
            sheet.draw_rect(box, color=None, fill=_rgb(fill), width=0, overlay=False)


def _place(story: Any, area: Any) -> bool:
    """Lay out the next page, and say whether more pages follow.

    다음 쪽을 앉히고, 뒤에 쪽이 더 있는지 알려 준다.
    """
    mupdf: Any = pymupdf
    box = mupdf.Rect(area)
    for _ in range(PLACE_TRIES):
        more, filled = story.place(box)
        if filled[3] - box.y1 < RUNAWAY:
            return bool(more)
        box.y1 -= PLACE_STEP
    # Better no file than a file with a page of the conversation missing.
    # 대화 한 쪽이 빠진 파일을 주느니 파일을 주지 않는다.
    raise RuntimeError("PDF layout ran past the bottom of a page")


_Link = tuple[int, tuple[float, float, float, float], str]


def _link_noter(links: list[_Link], sheet: int) -> Any:
    """A callback that writes down where the links of one page are.

    한 쪽의 링크가 어디 있는지 적어 두는 콜백.
    """

    def note(position: Any) -> None:
        # The engine reuses one position object, so its values are copied out.
        # 엔진이 위치 객체 하나를 돌려쓰므로 값을 꺼내 둔다.
        if position.open_close & 1 and position.href:
            left, top, right, bottom = position.rect
            links.append((sheet, (left, top, right, bottom), str(position.href)))

    return note


def _compose(body: str) -> Any:
    """The pages of the HTML, as a document with its links in place.

    HTML을 쪽으로 앉힌 문서. 링크도 제자리에 달려 있다.
    """
    mupdf: Any = pymupdf
    archive = mupdf.Archive()
    for name, content in _fonts().items():
        archive.add(content, name)
    story = mupdf.Story(html=body, user_css=_CSS, archive=archive)
    page = mupdf.paper_rect("a4")
    area = page + (PAGE_MARGIN, PAGE_MARGIN, -PAGE_MARGIN, -FOOTER_MARGIN)
    buffer = io.BytesIO()
    writer = mupdf.DocumentWriter(buffer)
    links: list[_Link] = []
    more = True
    number = 0
    while more:
        more = _place(story, area)
        story.element_positions(_link_noter(links, number))
        device = writer.begin_page(page)
        story.draw(device)
        writer.end_page()
        number += 1
    writer.close()
    document = mupdf.open(stream=buffer.getvalue(), filetype="pdf")
    for sheet, box, href in links:
        document[sheet].insert_link({"kind": mupdf.LINK_URI, "from": mupdf.Rect(box), "uri": href})
    return document


def _layout(body: str, title: str, exported_on: str) -> bytes:
    mupdf: Any = pymupdf
    fonts = _fonts()
    document = _compose(body)
    page = mupdf.paper_rect("a4")

    measure = mupdf.Font(fontbuffer=fonts["body-Regular.ttf"])
    for number, sheet in enumerate(document, start=1):
        _shade(sheet)
        label = str(number)
        sheet.insert_font(fontname="pagenumber", fontbuffer=fonts["body-Regular.ttf"])
        left = (page.width - measure.text_length(label, fontsize=9)) / 2
        sheet.insert_text(
            (left, page.height - PAGE_NUMBER_BASELINE),
            label,
            fontname="pagenumber",
            fontsize=9,
            color=MUTED_RGB,
        )

    # File properties carry the export, never a person: no account name, no real time.
    # 파일 속성에는 내보내기 정보만 담는다. 계정 이름도, 실제 시각도 넣지 않는다.
    stamp = "D:" + exported_on.replace("-", "") + "000000+09'00'"
    document.set_metadata(
        {
            "title": title,
            "author": AUTHOR,
            "creator": AUTHOR,
            "producer": AUTHOR,
            "subject": "",
            "keywords": "",
            "creationDate": stamp,
            "modDate": stamp,
        }
    )
    # Keep only the glyphs the pages use: four whole fonts are about 11 MB, a page of
    # text about 100 KB.
    # 쪽에서 쓴 글자만 남긴다. 글꼴 넷을 통째로 넣으면 11MB쯤이고, 글 한 쪽은 100KB쯤이다.
    document.subset_fonts()
    data: bytes = document.tobytes(garbage=4, deflate=True)
    return data


def build_export_pdf(
    conversations: Sequence[tuple[str, Sequence[ExportTurn]]], exported_on: str
) -> bytes:
    """One PDF file for one or more conversations, each starting on its own page.

    대화 하나 이상을 PDF 파일 하나로. 대화마다 새 쪽에서 시작한다.
    """
    only = conversations[0][0] if len(conversations) == 1 else ""
    document_title = _readable(conversation_title(only)) if only else "다정 AI 대화"
    with _BUILD_LOCK:
        body = "".join(
            _conversation_html(title, turns, exported_on, first=index == 0)
            for index, (title, turns) in enumerate(conversations)
        )
        return _layout(body, document_title, exported_on)


def _document_html(title: str, created_on: str, body: str, references: Sequence[str]) -> str:
    heading = _words([(_readable(title), _PLAIN)])
    out = [
        f"<h1>{heading}</h1>",
        f'<p class="meta">만든 날: {html.escape(created_on)}</p>',
        _blocks(answer_tree(answer_parser(), _readable(body)).children),
    ]
    if references:
        items = "".join(f"<li>{_words([(_readable(label), _PLAIN)])}</li>" for label in references)
        out.append(f"<h2>참고 자료</h2><ol>{items}</ol>")
    return "".join(out)


def build_document_pdf(title: str, created_on: str, body: str, references: Sequence[str]) -> bytes:
    """One PDF file for a document made inside an answer (운하 2027-01-01).

    답 안에서 만든 문서 하나를 PDF 파일로 (운하 2027-01-01).
    The look is the export's for now; the document layout is not settled yet.
    모양은 지금은 내보내기와 같다. 문서 모양은 아직 정해지지 않았다.
    """
    with _BUILD_LOCK:
        body_html = _document_html(title, created_on, body, references)
        return _layout(body_html, _readable(title), created_on)
