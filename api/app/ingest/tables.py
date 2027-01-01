"""Markdown tables in parsed text: repair, cut between rows, find broken ones (운하 2027-01-01).

파싱된 글 속의 마크다운 표: 고치기, 줄 사이에서 자르기, 깨진 표 찾기 (운하 2027-01-01).
A table reads as a table only when its header row and the rule row under it have the same
number of cells. Two things broke that in the index: the chunker cut a long table by
character count, so later pieces held rows with no header (often half a row), and a parser
wrote a merged-cell table whose header and rule row disagree.
표는 머리줄과 그 아래 구분선의 칸 수가 같아야 표로 읽힌다. 색인에서 이게 두 가지로 깨졌다:
청커가 긴 표를 글자 수로 잘라 뒤 조각에 머리줄 없는 줄(반쪽 줄도 많다)만 남았고, 파서가 칸이
합쳐진 표를 머리줄과 구분선의 칸 수가 다르게 썼다.
Pure functions — no I/O, no LLM.
순수 함수 — I/O 없음, LLM 없음.
"""

from __future__ import annotations

import re

# The rule row under a header: dashes between pipes, e.g. "| --- | --- |" or "---|---".
# 머리줄 아래 구분선: 세로선 사이의 줄표, 예: "| --- | --- |" 또는 "---|---".
_RULE = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")
_UNESCAPED_PIPE = re.compile(r"(?<!\\)\|")
_RULE_CELL = "---"


def _is_rule(line: str) -> bool:
    return "|" in line and "-" in line and _RULE.match(line) is not None


def _cells(line: str) -> list[str]:
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    return [cell.strip() for cell in _UNESCAPED_PIPE.split(body)]


def _is_header(lines: list[str], index: int) -> bool:
    # A row followed by a rule row; the two may still disagree on the number of cells.
    # 구분선이 바로 뒤따르는 줄. 둘의 칸 수는 아직 다를 수 있다.
    return (
        index + 1 < len(lines)
        and "|" in lines[index]
        and not _is_rule(lines[index])
        and _is_rule(lines[index + 1])
    )


def _row(cells: list[str]) -> str:
    return "| " + " | ".join(cells) + " |"


def _is_lone_cell(lines: list[str], index: int) -> bool:
    # A one-cell row with no rule row and no table line above or below it. A scanned page
    # read by the vision model comes back with a boxed title written this way.
    # 구분선도, 위아래 표 줄도 없는 한 칸짜리 줄. 비전 모델이 읽은 그림 쪽은 상자 안 제목을
    # 이렇게 적어 온다.
    line = lines[index].strip()
    if not (line.startswith("|") and line.endswith("|")) or line.endswith("\\|"):
        return False
    cells = _cells(line)
    if _is_rule(line) or len(cells) != 1 or not cells[0]:
        return False
    above = lines[index - 1] if index > 0 else ""
    below = lines[index + 1] if index + 1 < len(lines) else ""
    return "|" not in above and "|" not in below


def repair_tables(text: str) -> str:
    """Make a table's header and rule row agree, so it reads as a table.

    표의 머리줄과 구분선의 칸 수를 맞춰 표로 읽히게 한다.
    Only a table whose two rows disagree is touched: the shorter one is widened with empty
    cells, and a second rule row inside that table (parser noise) is dropped. A one-cell row
    standing alone is not a table either, so it keeps its words and loses the bars. Every
    other line comes back exactly as written.
    두 줄의 칸 수가 다른 표만 손댄다: 짧은 쪽을 빈 칸으로 넓히고, 그 표 안에 또 나오는
    구분선(파서 잡음)은 뺀다. 혼자 있는 한 칸짜리 줄도 표가 아니므로 글자는 두고 세로줄만
    뗀다. 그 밖의 줄은 쓰인 그대로 돌려준다.
    """
    lines = text.split("\n")
    out: list[str] = []
    index = 0
    while index < len(lines):
        if not _is_header(lines, index):
            line = lines[index]
            out.append(_cells(line)[0] if _is_lone_cell(lines, index) else line)
            index += 1
            continue
        header, rule = _cells(lines[index]), _cells(lines[index + 1])
        broken = len(header) != len(rule)
        if broken:
            width = max(len(header), len(rule))
            out.append(_row(header + [""] * (width - len(header))))
            out.append(_row([_RULE_CELL] * width))
        else:
            out.extend(lines[index : index + 2])
        index += 2
        # The table runs to the next empty line.
        # 표는 다음 빈 줄까지 이어진다.
        while index < len(lines) and lines[index].strip():
            if not (broken and _is_rule(lines[index])):
                out.append(lines[index])
            index += 1
    return "\n".join(out)


def split_table(block: str, limit: int) -> list[str] | None:
    """Cut a too-long block that holds a table between rows; None when it holds no table.

    표가 든 너무 긴 덩어리를 줄 사이에서 자른다. 표가 없으면 None.
    Every piece after the first starts with the header and rule row again, so its rows keep
    their column names. A piece can still be longer than the limit when one row alone is;
    the caller cuts that one by characters as before.
    둘째 조각부터는 머리줄과 구분선으로 다시 시작해서 줄마다 열 이름이 남는다. 줄 하나가
    한도보다 길면 그 조각은 여전히 한도를 넘는다. 그런 조각은 부르는 쪽이 예전처럼 글자 수로
    자른다.
    """
    lines = block.split("\n")
    start = next((i for i in range(len(lines)) if _is_header(lines, i)), None)
    if start is None:
        # Rows with no header of their own: still cut between rows, never inside one.
        # 머리줄이 없는 줄들: 그래도 줄 사이에서 자르고 줄 안에서는 자르지 않는다.
        if len(lines) < 2 or not all(line.lstrip().startswith("|") for line in lines):
            return None
        lead, header, rows = [], [], lines
    else:
        lead, header, rows = lines[:start], lines[start : start + 2], lines[start + 2 :]

    pieces: list[str] = []
    current = [*lead, *header]
    has_row = False
    for row in rows:
        if has_row and len("\n".join([*current, row])) > limit:
            pieces.append("\n".join(current))
            current = [*header, row]
        else:
            current.append(row)
        has_row = True
    pieces.append("\n".join(current))
    return pieces


def has_broken_table(text: str) -> bool:
    """True when this text shows table marks instead of a table.

    이 글이 표 대신 표 기호를 보여 주면 True.
    That is a table row outside any table (its header stayed in an earlier chunk), a rule
    row with no header above it, or a header and rule row that disagree.
    곧 표 밖에 있는 표 줄(머리줄이 앞 청크에 남았다), 위에 머리줄이 없는 구분선, 칸 수가
    서로 다른 머리줄과 구분선.
    """
    lines = text.split("\n")
    index = 0
    while index < len(lines):
        if _is_header(lines, index):
            if len(_cells(lines[index])) != len(_cells(lines[index + 1])):
                return True
            index += 2
            while index < len(lines) and lines[index].strip():
                index += 1
            continue
        line = lines[index].strip()
        if _is_rule(line) or (line.startswith("|") and line.endswith("|") and line.count("|") >= 2):
            return True
        index += 1
    return False
