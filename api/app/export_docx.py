"""Word (.docx) export for a person's own conversations (운하 결정 2027-01-01).

내 대화의 Word(.docx) 내보내기 (운하 결정 2027-01-01).

The file carries the turns the Markdown export carries: title, export date, then my
and AI turns, with no source names. Unlike the Markdown file it leaves the citation
numbers out of the answers as well (운하 2027-01-01): a `[3]` points at nothing once
the answer is outside the chat. Answers are Markdown, so their headings, emphasis,
lists, tables, code, quotes, and links become Word formatting; my own questions go in
as typed, like the chat shows them. Fonts are named, not embedded, so the reader's
computer draws them.

파일에는 Markdown 내보내기와 같은 턴이 담긴다: 제목, 내보낸 날, 그다음 나와 AI의 턴.
자료 이름은 없다. Markdown 파일과 달리 답의 인용 번호도 뺀다 (운하 2027-01-01). 답이
채팅 밖으로 나가면 `[3]`이 가리키는 것이 없기 때문이다. 답은 Markdown이라 제목·강조·
목록·표·코드·인용·링크를 Word 서식으로 바꾸고, 내 질문은 채팅 화면처럼 쓴 그대로 넣는다.
글꼴은 파일에 넣지 않고 이름만 적어, 읽는 사람 컴퓨터의 글꼴로 그려진다.
"""

from __future__ import annotations

import io
import re
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any, cast

from docx import Document
from docx.document import Document as WordDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from docx.styles.style import ParagraphStyle
from docx.text.paragraph import Paragraph
from markdown_it import MarkdownIt
from markdown_it.tree import SyntaxTreeNode

from api.app.export_conversations import ExportTurn, conversation_title

DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

# 맑은 고딕 ships with Windows and with Word for Mac; other readers fall back on their own.
# 맑은 고딕은 Windows와 Mac용 Word에 들어 있다. 다른 프로그램은 자기 글꼴로 대신 그린다.
BODY_FONT = "맑은 고딕"
CODE_FONT = "Consolas"
AUTHOR = "다정 AI"

# The site's primary and primary-soft colours, so the file reads like the chat.
# 사이트의 primary와 primary-soft 색. 파일이 채팅 화면과 같은 인상이 되게 한다.
INK = RGBColor(0x22, 0x22, 0x22)
PRIMARY = RGBColor(0x42, 0x2A, 0x1E)
MUTED = RGBColor(0x77, 0x6E, 0x66)
HEADER_FILL = "F4E9D4"
CODE_FILL = "F4F4F4"
HAIRLINE = "D9CFC4"
TABLE_LINE = "B8B0A6"

LIST_STEP_CM = 0.63
QUOTE_INDENT_CM = 0.5
BULLETS = ("•", "◦", "▪")

# Characters XML 1.0 cannot hold; lxml refuses a string that has one.
# XML 1.0에 담을 수 없는 글자. 하나라도 있으면 lxml이 문자열을 거부한다.
_XML_ILLEGAL = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")

# A citation number in an answer, with the spaces before it: "입니다 [1][2]." reads
# "입니다." once they are gone. Every `[n]` in a stored answer is a citation marker
# (cite.py removes the ones without a source), and code is never searched.
# 답 안의 인용 번호와 그 앞의 빈칸. 지우고 나면 "입니다 [1][2]."가 "입니다."로 읽힌다.
# 저장된 답의 `[n]`은 모두 인용 marker이고(출처 없는 것은 cite.py가 지운다), 코드 안은
# 찾지 않는다.
_CITATION = re.compile(r"[ \t]*(?:\[\d{1,3}\][ \t]*)*\[\d{1,3}\]")

# Emphasis the CommonMark rules leave as literal marks: `**95℃**로` closes after a
# symbol and before a particle, which the rules do not count as a closing. The chat
# screen eases this next to Korean (remark-cjk-friendly), so the file does the same.
# CommonMark 규칙이 글자로 남기는 강조. `**95℃**로`는 기호 뒤, 조사 앞에서 닫혀서 규칙상
# 닫힘이 아니다. 채팅 화면은 한글 옆에서 이 규칙을 풀어 주므로(remark-cjk-friendly) 파일도
# 똑같이 한다.
_LOOSE_EMPHASIS = re.compile(r"\*\*(?=\S)(.+?)(?<=\S)\*\*|~~(?=\S)(.+?)(?<=\S)~~")

# Schema order inside w:pPr, w:tblPr and w:tcPr: a new child goes before these.
# w:pPr, w:tblPr, w:tcPr 안의 스키마 순서. 새 자식은 이것들 앞에 넣는다.
_AFTER_SHADE = (
    "w:tabs",
    "w:suppressAutoHyphens",
    "w:kinsoku",
    "w:wordWrap",
    "w:overflowPunct",
    "w:topLinePunct",
    "w:autoSpaceDE",
    "w:autoSpaceDN",
    "w:bidi",
    "w:adjustRightInd",
    "w:snapToGrid",
    "w:spacing",
    "w:ind",
    "w:contextualSpacing",
    "w:mirrorIndents",
    "w:suppressOverlap",
    "w:jc",
    "w:textDirection",
    "w:textAlignment",
    "w:textboxTightWrap",
    "w:outlineLvl",
    "w:divId",
    "w:cnfStyle",
    "w:rPr",
    "w:sectPr",
    "w:pPrChange",
)
_AFTER_BORDER = ("w:shd", *_AFTER_SHADE)
_AFTER_TABLE_MARGINS = ("w:tblLook", "w:tblCaption", "w:tblDescription", "w:tblPrChange")
_AFTER_TABLE_BORDERS = ("w:shd", "w:tblLayout", "w:tblCellMar", *_AFTER_TABLE_MARGINS)
_AFTER_CELL_SHADE = (
    "w:noWrap",
    "w:tcMar",
    "w:textDirection",
    "w:tcFitText",
    "w:vAlign",
    "w:hideMark",
    "w:headers",
    "w:cellIns",
    "w:cellDel",
    "w:cellMerge",
    "w:tcPrChange",
)


@dataclass(frozen=True)
class _Inline:
    """Character formatting carried down through nested inline marks.

    겹친 인라인 표시를 따라 내려가는 글자 서식.
    """

    bold: bool = False
    italic: bool = False
    strike: bool = False
    code: bool = False
    link: bool = False
    muted: bool = False


@dataclass(frozen=True)
class _Block:
    """Where a block sits: how deep in lists, and whether inside a quote.

    블록이 놓인 자리: 목록 몇 겹 안인지, 인용 안인지.
    """

    depth: int = 0
    quote: bool = False


def _clean(text: str) -> str:
    return _XML_ILLEGAL.sub("", text)


def _is_cjk(char: str) -> bool:
    return bool(char) and (
        "\u1100" <= char <= "\u11ff"
        or "\u3040" <= char <= "\u30ff"
        or "\u3130" <= char <= "\u318f"
        or "\u3400" <= char <= "\u9fff"
        or "\uac00" <= char <= "\ud7a3"
        or "\uf900" <= char <= "\ufaff"
    )


def _loose_emphasis(text: str) -> list[tuple[str, bool, bool]]:
    """Split a text run into (text, bold, strike) where marks were left next to CJK.

    글 조각을 (글, 굵게, 취소선)으로 나눈다. 한중일 글자 옆에 남은 표시만 서식으로 바꾼다.
    """
    parts: list[tuple[str, bool, bool]] = []
    at = 0
    for match in _LOOSE_EMPHASIS.finditer(text):
        before = text[match.start() - 1] if match.start() else ""
        after = text[match.end()] if match.end() < len(text) else ""
        if not (_is_cjk(before) or _is_cjk(after)):
            continue
        if match.start() > at:
            parts.append((text[at : match.start()], False, False))
        bold = match.group(1) is not None
        parts.append((match.group(1) if bold else match.group(2), bold, not bold))
        at = match.end()
    if at < len(text):
        parts.append((text[at:], False, False))
    return parts


def _is_web_link(href: str) -> bool:
    return href.startswith(("http://", "https://", "mailto:"))


def _element(tag: str, **attrs: str) -> Any:
    element = OxmlElement(tag)
    for key, value in attrs.items():
        element.set(qn(f"w:{key}"), value)
    return element


def _set_fonts(target: Any, latin: str, east_asia: str = BODY_FONT) -> None:
    """Name the font for Latin and for Korean text, on a style or a run.

    스타일이나 run에 영문 글꼴과 한글 글꼴 이름을 적는다.
    """
    target.font.name = latin
    fonts = target.element.get_or_add_rPr().find(qn("w:rFonts"))
    # A theme font wins over a named one, so the theme attributes have to go.
    # 테마 글꼴이 이름으로 적은 글꼴을 이기므로 테마 속성을 지운다.
    for theme in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        fonts.attrib.pop(qn(theme), None)
    fonts.set(qn("w:eastAsia"), east_asia)
    fonts.set(qn("w:cs"), latin)


def _shade(paragraph: Paragraph, fill: str) -> None:
    properties: Any = paragraph._p.get_or_add_pPr()
    properties.insert_element_before(
        _element("w:shd", val="clear", color="auto", fill=fill), *_AFTER_SHADE
    )


def _border(paragraph: Paragraph, side: str, color: str = HAIRLINE) -> None:
    properties: Any = paragraph._p.get_or_add_pPr()
    borders = _element("w:pBdr")
    borders.append(_element(f"w:{side}", val="single", sz="6", space="4", color=color))
    properties.insert_element_before(borders, *_AFTER_BORDER)


def _hyperlink(paragraph: Paragraph, href: str) -> Any:
    relation = paragraph.part.relate_to(href, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)
    link = OxmlElement("w:hyperlink")
    link.set(qn("r:id"), relation)
    paragraph._p.append(link)
    return link


def _inline_children(node: SyntaxTreeNode) -> list[SyntaxTreeNode]:
    return [
        child for inline in node.children if inline.type == "inline" for child in inline.children
    ]


def _paragraph_style(
    document: WordDocument,
    name: str,
    size: float,
    *,
    bold: bool = False,
    color: RGBColor = INK,
    before: float = 0,
    after: float = 6,
) -> ParagraphStyle:
    style = cast(ParagraphStyle, document.styles[name])
    _set_fonts(style, BODY_FONT)
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.italic = False
    style.font.color.rgb = color
    style.paragraph_format.space_before = Pt(before)
    style.paragraph_format.space_after = Pt(after)
    return style


def _page_number(paragraph: Paragraph) -> None:
    run = paragraph.add_run()
    run.font.size = Pt(9)
    run.font.color.rgb = MUTED
    begin = _element("w:fldChar", fldCharType="begin")
    field = OxmlElement("w:instrText")
    field.set(qn("xml:space"), "preserve")
    field.text = "PAGE"
    end = _element("w:fldChar", fldCharType="end")
    for part in (begin, field, end):
        run._r.append(part)


def _new_document() -> WordDocument:
    """An empty A4 document with the export's styles and a page number.

    내보내기용 스타일과 쪽 번호를 넣은 빈 A4 문서.
    """
    document = Document()
    section = document.sections[0]
    section.page_width, section.page_height = Cm(21.0), Cm(29.7)
    section.left_margin = section.right_margin = Cm(2.4)
    section.top_margin = section.bottom_margin = Cm(2.4)

    normal = _paragraph_style(document, "Normal", 10.5)
    normal.paragraph_format.line_spacing = 1.15
    title = _paragraph_style(document, "Title", 20, bold=True, after=2)
    # The template underlines its Title in blue; the date line below carries the rule.
    # 기본 틀은 Title 아래에 파란 줄을 긋는다. 줄은 아래 날짜 줄이 대신 긋는다.
    title_properties: Any = title.element.get_or_add_pPr()
    for old in title_properties.findall(qn("w:pBdr")):
        title_properties.remove(old)
    # Heading 1 names the speaker; an answer's own headings start one level below.
    # Heading 1은 말한 사람 이름이다. 답 안의 제목은 한 단계 아래에서 시작한다.
    _paragraph_style(document, "Heading 1", 12, bold=True, color=PRIMARY, before=14, after=4)
    _paragraph_style(document, "Heading 2", 13, bold=True, before=12, after=4)
    _paragraph_style(document, "Heading 3", 11.5, bold=True, before=10, after=3)
    _paragraph_style(document, "Heading 4", 10.5, bold=True, before=8, after=2)

    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _page_number(footer)
    return document


class _Writer:
    """Appends conversations to one document, block by block.

    문서 하나에 대화를 블록 단위로 이어 붙인다.
    """

    def __init__(self, document: WordDocument) -> None:
        self.document = document
        # Raw HTML stays text: the chat screen shows it as typed, too.
        # HTML은 글자로 둔다. 채팅 화면도 쓴 그대로 보여 준다.
        self.markdown = MarkdownIt("commonmark", {"html": False}).enable(["table", "strikethrough"])
        self.last: Paragraph | None = None
        self.after_table = False
        # True until a line gets its first text: a citation taken from the very
        # start must not leave its space behind.
        # 줄에 첫 글자가 들어갈 때까지 True다. 맨 앞의 인용 번호를 지운 자리에 빈칸이
        # 남지 않게 한다.
        self.line_start = True

    # ── Paragraphs ──────────────────────────────────────────────────────────
    def _add(self, style: str | None = None) -> Paragraph:
        paragraph = self.document.add_paragraph(style=style)
        if self.after_table:
            # Word draws no gap under a table, so the next paragraph brings its own.
            # Word는 표 아래에 틈을 두지 않아, 다음 문단이 틈을 가져온다.
            paragraph.paragraph_format.space_before = Pt(8)
            self.after_table = False
        self.last = paragraph
        self.line_start = True
        return paragraph

    def _paragraph(self, where: _Block, marker: str | None = None) -> Paragraph:
        paragraph = self._add()
        layout = paragraph.paragraph_format
        indent = LIST_STEP_CM * where.depth + (QUOTE_INDENT_CM if where.quote else 0)
        if indent:
            layout.left_indent = Cm(indent)
        if where.depth:
            layout.space_after = Pt(2)
        if marker is not None:
            # The marker is plain text on a hanging indent, not Word numbering: the
            # numbers then match the answer in every program that opens the file.
            # 목록 표시는 Word 번호 매기기가 아니라 내어쓰기 위의 글자다. 그래야 파일을 여는
            # 어느 프로그램에서나 번호가 답과 같다.
            layout.first_line_indent = Cm(-LIST_STEP_CM)
            layout.tab_stops.add_tab_stop(Cm(indent))
            paragraph.add_run(f"{marker}\t")
        if where.quote:
            _border(paragraph, "left")
        return paragraph

    def _run(self, paragraph: Paragraph, text: str, look: _Inline, link: Any = None) -> None:
        text = _clean(text)
        if self.line_start:
            text = text.lstrip(" \t")
        if not text:
            return
        self.line_start = False
        run = paragraph.add_run(text)
        if look.bold:
            run.bold = True
        if look.italic:
            run.italic = True
        if look.strike:
            run.font.strike = True
        if look.code:
            _set_fonts(run, CODE_FONT)
            run.font.size = Pt(9.5)
        if look.link:
            run.font.underline = True
            run.font.color.rgb = PRIMARY
        elif look.muted:
            run.font.color.rgb = MUTED
        if link is not None:
            link.append(run._r)

    # ── Inline marks ────────────────────────────────────────────────────────
    def _inline(
        self, paragraph: Paragraph, nodes: Sequence[SyntaxTreeNode], look: _Inline, link: Any = None
    ) -> None:
        for node in nodes:
            kind = node.type
            if kind == "text":
                for text, bold, strike in _loose_emphasis(_CITATION.sub("", node.content)):
                    piece = replace(look, bold=look.bold or bold, strike=look.strike or strike)
                    self._run(paragraph, text, piece, link)
            elif kind == "strong":
                self._inline(paragraph, node.children, replace(look, bold=True), link)
            elif kind == "em":
                self._inline(paragraph, node.children, replace(look, italic=True), link)
            elif kind == "s":
                self._inline(paragraph, node.children, replace(look, strike=True), link)
            elif kind == "code_inline":
                self._run(paragraph, node.content, replace(look, code=True), link)
            elif kind == "softbreak":
                self._run(paragraph, " ", look, link)
            elif kind == "hardbreak":
                self._run(paragraph, "\n", look, link)
            elif kind == "link":
                href = str(node.attrs.get("href", ""))
                if link is None and _is_web_link(href):
                    inside = _hyperlink(paragraph, _clean(href))
                    self._inline(paragraph, node.children, replace(look, link=True), inside)
                else:
                    self._inline(paragraph, node.children, look, link)
            else:
                # An image keeps its description; anything else keeps its text.
                # 그림은 설명 글을 남기고, 그 밖의 것은 글자를 남긴다.
                self._run(paragraph, node.content, look, link)

    # ── Blocks ──────────────────────────────────────────────────────────────
    def _blocks(
        self, nodes: Sequence[SyntaxTreeNode], where: _Block, marker: str | None = None
    ) -> None:
        for node in nodes:
            kind = node.type
            if kind == "paragraph":
                paragraph = self._paragraph(where, marker)
                self._inline(paragraph, _inline_children(node), _Inline(muted=where.quote))
                marker = None
                continue
            if marker is not None:
                # A list item that opens with something else keeps its marker line.
                # 다른 것으로 시작하는 목록 항목도 표시 줄은 남긴다.
                self._paragraph(where, marker)
                marker = None
            if kind == "heading":
                level = min(int(node.tag[1:]) + 1, 4)
                self._inline(self._add(f"Heading {level}"), _inline_children(node), _Inline())
            elif kind in ("bullet_list", "ordered_list"):
                self._list(node, where)
            elif kind in ("fence", "code_block"):
                self._code(node.content, where)
            elif kind == "blockquote":
                self._blocks(node.children, replace(where, quote=True))
            elif kind == "table":
                self._table(node)
            elif kind == "hr":
                _border(self._add(), "bottom")
            elif node.content:
                self._run(self._paragraph(where), node.content, _Inline(muted=where.quote))
        if marker is not None:
            self._paragraph(where, marker)

    def _list(self, node: SyntaxTreeNode, where: _Block) -> None:
        ordered = node.type == "ordered_list"
        number = int(node.attrs.get("start", 1)) if ordered else 0
        inside = replace(where, depth=where.depth + 1)
        for item in node.children:
            marker = f"{number}." if ordered else BULLETS[min(where.depth, len(BULLETS) - 1)]
            number += 1
            self._blocks(item.children, inside, marker)
        if where.depth == 0 and self.last is not None:
            self.last.paragraph_format.space_after = Pt(6)

    def _code(self, text: str, where: _Block) -> None:
        paragraph = self._paragraph(where)
        paragraph.paragraph_format.line_spacing = 1.0
        paragraph.paragraph_format.space_after = Pt(6)
        _shade(paragraph, CODE_FILL)
        text = _clean(text.rstrip("\n"))
        if text:
            run = paragraph.add_run(text)
            _set_fonts(run, CODE_FONT)
            run.font.size = Pt(9)

    def _table(self, node: SyntaxTreeNode) -> None:
        rows = [row for section in node.children for row in section.children]
        columns = max((len(row.children) for row in rows), default=0)
        if columns == 0:
            return
        if self.after_table:
            # Word joins two tables that touch, so an empty line keeps them apart.
            # Word는 맞닿은 표 둘을 하나로 합치므로 빈 줄로 떼어 놓는다.
            self.document.add_paragraph()
        table = self.document.add_table(rows=len(rows), cols=columns)
        table.style = "Table Grid"
        for row_index, row in enumerate(rows):
            for column_index, cell_node in enumerate(row.children):
                cell = table.cell(row_index, column_index)
                paragraph = cell.paragraphs[0]
                paragraph.paragraph_format.space_after = Pt(0)
                align = str(cell_node.attrs.get("style", ""))
                if "right" in align:
                    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
                elif "center" in align:
                    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                header = cell_node.type == "th"
                self.line_start = True
                self._inline(paragraph, _inline_children(cell_node), _Inline(bold=header))
                if header:
                    cell_properties: Any = cell._tc.get_or_add_tcPr()
                    cell_properties.insert_element_before(
                        _element("w:shd", val="clear", color="auto", fill=HEADER_FILL),
                        *_AFTER_CELL_SHADE,
                    )
        properties: Any = table._tbl.tblPr
        borders = _element("w:tblBorders")
        for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
            borders.append(_element(f"w:{edge}", val="single", sz="4", space="0", color=TABLE_LINE))
        properties.insert_element_before(borders, *_AFTER_TABLE_BORDERS)
        margins = _element("w:tblCellMar")
        for edge, width in (("top", "70"), ("left", "120"), ("bottom", "70"), ("right", "120")):
            margins.append(_element(f"w:{edge}", w=width, type="dxa"))
        properties.insert_element_before(margins, *_AFTER_TABLE_MARGINS)
        self.after_table = True

    # ── Turns ───────────────────────────────────────────────────────────────
    def _typed(self, text: str) -> None:
        """My own turn: blank lines split paragraphs, single line ends stay line ends.

        내 턴: 빈 줄은 문단을 나누고, 줄바꿈은 줄바꿈으로 남는다.
        """
        for block in re.split(r"\n[ \t]*\n+", _clean(text)):
            if block.strip():
                self._add().add_run(block.strip("\n"))

    def conversation(
        self, title: str, turns: Sequence[ExportTurn], exported_on: str, *, first: bool
    ) -> None:
        heading = self._add("Title")
        heading.add_run(_clean(conversation_title(title)))
        heading.paragraph_format.page_break_before = not first
        date_line = self._add()
        date = date_line.add_run(f"내보낸 날: {exported_on}")
        date.font.size = Pt(9)
        date.font.color.rgb = MUTED
        _border(date_line, "bottom")
        for turn in turns:
            self._add("Heading 1").add_run("나" if turn.mine else AUTHOR)
            if turn.mine:
                self._typed(turn.text)
            else:
                tree = SyntaxTreeNode(self.markdown.parse(_clean(turn.text)))
                self._blocks(tree.children, _Block())


def build_export_docx(
    conversations: Sequence[tuple[str, Sequence[ExportTurn]]], exported_on: str
) -> bytes:
    """One Word file for one or more conversations, each starting on its own page.

    대화 하나 이상을 Word 파일 하나로. 대화마다 새 쪽에서 시작한다.
    """
    document = _new_document()
    writer = _Writer(document)
    for index, (title, turns) in enumerate(conversations):
        writer.conversation(title, turns, exported_on, first=index == 0)

    # File properties carry the export, never a person: no account name, no real time.
    # 파일 속성에는 내보내기 정보만 담는다. 계정 이름도, 실제 시각도 넣지 않는다.
    properties = document.core_properties
    only = conversations[0][0] if len(conversations) == 1 else ""
    properties.title = _clean(conversation_title(only)) if only else "다정 AI 대화"
    properties.author = AUTHOR
    properties.last_modified_by = AUTHOR
    properties.comments = ""
    properties.created = properties.modified = datetime.strptime(exported_on, "%Y-%m-%d")

    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()
