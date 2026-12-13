"""Plain-text citation snippets (운하 2026-12-13).

인용 미리보기용 일반 글 (운하 2026-12-13).
Indexed text is Markdown (MarkItDown turns Word tables into `| a | b |` rows), so
the first 120 raw characters often showed only table syntax. A snippet is now
the passage as plain text, starting at the sentence that best matches the
answer sentence citing it.
색인된 글은 마크다운이라(MarkItDown이 워드 표를 `| a | b |` 줄로 바꾼다) 앞
120자가 표 기호뿐인 경우가 많았다. 이제 미리보기는 일반 글로 바꾼 뒤, 그 자료를
인용한 답변 문장과 가장 닮은 문장에서 시작한다.
"""

from __future__ import annotations

import re
from pathlib import PurePath

_TABLE_RULE = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$")
_HORIZONTAL_RULE = re.compile(r"^\s*([-*_]\s*){3,}$")
_LINE_MARKS = re.compile(r"^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)")
_IMAGE = re.compile(r"!\[([^\]]*)\]\([^)]*\)")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")
_HTML_BREAK = re.compile(r"<br\s*/?>", re.IGNORECASE)
_HTML_TAG = re.compile(r"</?[A-Za-z][^>]*>")
# An opening ** never follows a word or dash, so masks like 010-**-1234 never pair up.
# 여는 **는 글자나 줄표 바로 뒤에 오지 않는다. 그래서 010-**-1234 같은 가림은 짝이 안 된다.
# A closing ** never follows a space or dash either.
# 닫는 **도 빈칸이나 줄표 바로 뒤에 오지 않는다.
_STRONG = re.compile(r"(?<![-\w*])(\*\*|__)(?!\s)(.+?)(?<![\s-])\1")
# Bold cut by a chunk edge leaves a lone ** at a word edge; masks like 010-**-1234 stay.
# 청크 경계에 잘린 굵게 표시는 단어 끝에 ** 하나를 남긴다. 010-**-1234 같은 가림은 둔다.
_LONE_STRONG = re.compile(r"(?<!\S)\*\*|\*\*(?!\S)")
_EMPHASIS = re.compile(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])")
_ESCAPE = re.compile(r"\\([\\`*_{}\[\]()#+\-.!|])")
_SPACES = re.compile(r"\s+")
# A table row, even when a chunk starts mid-row: edged by a pipe, or holding " | ".
# 표의 한 줄. 청크가 줄 중간에서 시작해도: 양끝에 파이프가 있거나 " | "가 있다.
_TABLE_ROW = re.compile(r"^\s*\||\|\s*$|\s\|\s")
_SENTENCE_END = re.compile(r"(?<=[.!?。])\s+")
_MARKER = re.compile(r"\[\d+\]")
_ELLIPSIS = "…"


def _inline(text: str) -> str:
    text = _IMAGE.sub(r"\1", text)
    text = _LINK.sub(r"\1", text)
    text = _HTML_BREAK.sub(" ", text)
    text = _HTML_TAG.sub("", text)
    text = _STRONG.sub(r"\2", text)
    text = _LONE_STRONG.sub("", text)
    text = _EMPHASIS.sub(r"\1", text)
    text = text.replace("`", "")
    text = _ESCAPE.sub(r"\1", text)
    return _SPACES.sub(" ", text).strip()


def plain_lines(markdown: str) -> list[str]:
    """Markdown to plain lines: table cells flattened, marks and rules dropped.

    마크다운을 일반 글 줄로: 표 칸은 펼치고, 표시와 구분선은 버린다.
    """
    lines: list[str] = []
    for raw in markdown.splitlines():
        if _TABLE_RULE.match(raw) or _HORIZONTAL_RULE.match(raw):
            continue
        line = raw.strip()
        if _TABLE_ROW.search(line):
            cells = [_inline(cell) for cell in line.strip("|").split("|")]
            line = " ".join(cell for cell in cells if cell)
        else:
            line = _inline(_LINE_MARKS.sub("", line))
        if line:
            lines.append(line)
    return lines


def _bigrams(text: str) -> set[str]:
    squeezed = _SPACES.sub("", text)
    return {squeezed[i : i + 2] for i in range(len(squeezed) - 1)}


def cited_sentence(answer: str, marker: int) -> str:
    """The answer sentence that first cites [marker], without markers or Markdown.

    [marker]를 처음 인용한 답변 문장. 마커와 마크다운은 뺀다.
    """
    at = answer.find(f"[{marker}]")
    if at < 0:
        return ""
    before = answer[:at]
    start = max(before.rfind("\n"), *(before.rfind(end + " ") for end in ".!?")) + 1
    return " ".join(plain_lines(_MARKER.sub("", answer[start:at])))


def snippet_for(text: str, source_file: str, near: str, limit: int) -> str:
    """Plain-text snippet of a chunk, starting at the sentence most like `near`.

    청크의 일반 글 미리보기. `near`와 가장 닮은 문장에서 시작한다.
    A first line that only repeats the file name is dropped.
    파일 이름만 되풀이하는 첫 줄은 뺀다.
    """
    lines = plain_lines(text)
    title = PurePath(source_file).stem.strip()
    if lines and title and lines[0] == title and len(lines) > 1:
        lines = lines[1:]
    sentences = [s for line in lines for s in _SENTENCE_END.split(line) if s]
    if not sentences:
        return ""
    target = _bigrams(near)
    best = 0
    if target:
        scores = [len(target & _bigrams(s)) / (len(_bigrams(s)) ** 0.5 or 1) for s in sentences]
        if max(scores) > 0:
            best = scores.index(max(scores))
    body = " ".join(sentences[best:])
    prefix = _ELLIPSIS if best > 0 else ""
    if len(body) <= limit:
        return prefix + body
    cut = body[:limit]
    space = cut.rfind(" ")
    if space > limit // 2:
        cut = cut[:space]
    return prefix + cut.rstrip() + _ELLIPSIS
