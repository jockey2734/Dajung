"""How an export reads an answer: rules the Word and PDF files share (운하 2027-01-01).

내보내기가 답을 읽는 규칙. Word와 PDF 파일이 같이 쓴다 (운하 2027-01-01).

Both files are built from the same Markdown tree with the same exceptions, so a
conversation reads the same in either: citation numbers are left out, bold that
CommonMark leaves as marks next to Korean becomes bold, raw HTML stays text, and
only web links become links.

두 파일은 같은 Markdown 트리와 같은 예외 규칙으로 만든다. 그래서 대화가 어느 쪽에서나
똑같이 읽힌다: 인용 번호는 빼고, CommonMark가 한글 옆에 글자로 남기는 굵게는 굵게로
바꾸고, HTML은 글자로 두고, 웹 주소만 링크로 만든다.
"""

from __future__ import annotations

import re

from markdown_it import MarkdownIt
from markdown_it.tree import SyntaxTreeNode

# Characters XML 1.0 cannot hold; lxml refuses a string that has one, and a PDF has
# no use for them either.
# XML 1.0에 담을 수 없는 글자. 하나라도 있으면 lxml이 문자열을 거부하고, PDF에도 쓸모가 없다.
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
# screen eases this next to Korean (remark-cjk-friendly), so the files do the same.
# CommonMark 규칙이 글자로 남기는 강조. `**95℃**로`는 기호 뒤, 조사 앞에서 닫혀서 규칙상
# 닫힘이 아니다. 채팅 화면은 한글 옆에서 이 규칙을 풀어 주므로(remark-cjk-friendly) 파일도
# 똑같이 한다.
_LOOSE_EMPHASIS = re.compile(r"\*\*(?=\S)(.+?)(?<=\S)\*\*|~~(?=\S)(.+?)(?<=\S)~~")


def clean_text(text: str) -> str:
    return _XML_ILLEGAL.sub("", text)


def without_citations(text: str) -> str:
    return _CITATION.sub("", text)


def _is_cjk(char: str) -> bool:
    return bool(char) and (
        "\u1100" <= char <= "\u11ff"
        or "\u3040" <= char <= "\u30ff"
        or "\u3130" <= char <= "\u318f"
        or "\u3400" <= char <= "\u9fff"
        or "\uac00" <= char <= "\ud7a3"
        or "\uf900" <= char <= "\ufaff"
    )


def loose_emphasis(text: str) -> list[tuple[str, bool, bool]]:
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


def is_web_link(href: str) -> bool:
    return href.startswith(("http://", "https://", "mailto:"))


def answer_parser() -> MarkdownIt:
    """The Markdown reader for answers. Raw HTML stays text, as the chat screen shows it.

    답을 읽는 Markdown 해석기. HTML은 글자로 둔다. 채팅 화면도 쓴 그대로 보여 준다.
    """
    return MarkdownIt("commonmark", {"html": False}).enable(["table", "strikethrough"])


def answer_tree(parser: MarkdownIt, text: str) -> SyntaxTreeNode:
    return SyntaxTreeNode(parser.parse(clean_text(text)))


def inline_children(node: SyntaxTreeNode) -> list[SyntaxTreeNode]:
    return [
        child for inline in node.children if inline.type == "inline" for child in inline.children
    ]
