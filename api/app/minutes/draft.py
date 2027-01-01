"""From a meeting memo to a minutes draft, with every line checked (ADR-048).

회의 메모에서 회의록 초안으로. 줄마다 코드가 확인한다 (ADR-048).

The local model only, called directly: this path never reaches the paid fallback. The
model points at memo lines by number; code decides whether that holds up. A line whose
numbers are not in the memo lines it points at keeps its text and loses its evidence, so
the page marks it. Code cannot tell a changed meaning; a person reads the draft.
로컬 모델만, 직접 부른다. 이 길은 유료 대체로 가지 않는다. 모델은 메모 줄을 번호로
가리키고, 맞는지는 코드가 정한다. 가리킨 메모 줄에 없는 숫자가 든 줄은 글은 두고 근거를
뺀다. 그러면 화면이 표시한다. 뜻이 바뀐 것은 코드가 알 수 없다. 초안은 사람이 읽는다.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from api.app.core.config import settings
from api.app.llm import local_llm
from api.app.roster_doc import DEPARTMENT_ORDER
from api.app.schemas.minutes import AGENDA_MAX_CHARS, LINE_MAX_CHARS, MinutesBody

# The page's own limits (schemas/minutes). A lower cap would end a list early and silently;
# a reply that is too long runs into max_tokens instead and fails where people can see it.
# 화면의 한도와 같다 (schemas/minutes). 더 낮추면 목록이 말없이 끊긴다. 너무 긴 답은
# max_tokens에 걸려 보이는 실패가 된다.
_MAX_LINES = {"agenda": 30, "content": 300, "todos": 100, "etc": 100}
_MAX_EVIDENCE = 3


class DraftError(Exception):
    """The model's reply cannot be used.

    모델의 답을 쓸 수 없다.
    """


class DraftCutOffError(DraftError):
    """The reply ended before the minutes did.

    회의록이 끝나기 전에 답이 끊겼다.
    """


@dataclass(frozen=True)
class Draft:
    agenda: list[str]
    body: MinutesBody


def _row(**extra: Any) -> dict[str, Any]:
    fields: dict[str, Any] = {
        "text": {"type": "string"},
        **extra,
        "lines": {"type": "array", "items": {"type": "integer"}, "maxItems": _MAX_EVIDENCE},
    }
    return {
        "type": "object",
        "properties": fields,
        "required": list(fields),
        "additionalProperties": False,
    }


def _schema() -> dict[str, Any]:
    line = _row()
    todo = _row(
        department={"type": "string", "enum": ["", *DEPARTMENT_ORDER]}, due={"type": "string"}
    )
    items = {"agenda": {"type": "string"}, "content": line, "todos": todo, "etc": line}
    return {
        "type": "object",
        "properties": {
            key: {"type": "array", "items": item, "maxItems": _MAX_LINES[key]}
            for key, item in items.items()
        },
        "required": list(items),
        "additionalProperties": False,
    }


def memo_lines(memo: str) -> list[str]:
    return [line.strip() for line in memo.splitlines() if line.strip()]


def line_mark(line: str) -> str:
    """A short mark for one memo line (FNV-1a, 32 bit), the same in web/src/lib/minutes.ts.

    메모 한 줄의 짧은 표시값 (FNV-1a 32비트). web/src/lib/minutes.ts와 같다.
    A line number would point at another line once the memo is edited.
    줄 번호는 메모를 고치면 다른 줄을 가리키게 된다.
    """
    value = 0x811C9DC5
    for byte in line.strip().encode("utf-8"):
        value = ((value ^ byte) * 0x01000193) & 0xFFFFFFFF
    return f"{value:08x}"


_NUMBER = re.compile(r"(\d+(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(만|천)?")
_UNITS = {"만": 10_000, "천": 1_000}


def _numbers(text: str) -> set[str]:
    """The numbers in a text, written one way: "3만" and "30,000" are the same.

    글 속의 숫자를 한 모양으로. "3만"과 "30,000"은 같다.
    """
    found = set()
    for whole, fraction, unit in _NUMBER.findall(text):
        value = float(f"{whole.replace(',', '')}.{fraction or 0}") * _UNITS.get(unit, 1)
        found.add(f"{value:g}" if value < 1e6 else str(round(value)))
    return found


_WEEKDAYS = "월화수목금토일"
_MONTH_DAY = re.compile(r"(?:(\d{4})\s*[년./-]\s*)?(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})\s*일?")
_DAY = re.compile(r"(\d{1,2})일")
_AFTER = re.compile(r"(\d{1,2})\s*(일|주)\s*(?:뒤|후)")
_WEEKDAY = re.compile(r"(?:(이번|다음|다다음)\s*주\s*)?([월화수목금토일])요일")
_NEAR = {"오늘": 0, "내일": 1, "모레": 2}


def _date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def due_date(words: str, meeting: date) -> str:
    """The date a deadline means, counted from the meeting; the words themselves if unclear.

    기한이 뜻하는 날짜를 회의 날짜에서 센다. 분명하지 않으면 적힌 말 그대로.
    """
    words = words.strip()
    said = re.sub(r"\s*\([월화수목금토일]\)", "", words)
    said = re.sub(r"\s*까지$", "", said).strip()
    found: date | None = None
    if said in _NEAR:
        found = meeting + timedelta(days=_NEAR[said])
    elif match := _AFTER.fullmatch(said):
        found = meeting + timedelta(days=int(match[1]) * (7 if match[2] == "주" else 1))
    elif match := _MONTH_DAY.fullmatch(said):
        month, day = int(match[2]), int(match[3])
        found = _date(int(match[1] or meeting.year), month, day)
        if match[1] is None and found is not None and found < meeting:
            found = _date(meeting.year + 1, month, day)
    elif match := _DAY.fullmatch(said):
        found = _date(meeting.year, meeting.month, int(match[1]))
    elif match := _WEEKDAY.fullmatch(said):
        day_of_week = _WEEKDAYS.index(match[2])
        if match[1] is None:
            found = meeting + timedelta(days=(day_of_week - meeting.weekday()) % 7)
        else:
            monday = meeting - timedelta(days=meeting.weekday())
            weeks = ("이번", "다음", "다다음").index(match[1])
            found = monday + timedelta(days=7 * weeks + day_of_week)
    # A deadline before the meeting was read wrong.
    # 회의보다 앞선 기한은 잘못 읽은 것이다.
    return found.isoformat() if found is not None and found >= meeting else words


def _squeezed(text: str) -> str:
    return re.sub(r"\s+", "", text)


def _evidence(
    text: str, numbers: object, lines: list[str], topics: list[str]
) -> tuple[str | None, str]:
    """The marks of the memo lines a draft line rests on, and those lines' text.

    초안 줄이 기댄 메모 줄의 표시값과 그 줄들의 글.
    A number inside a topic's name ("2월 다회") is not checked: the memo has it in a heading.
    주제 이름 속의 숫자("2월 다회")는 보지 않는다. 메모에서는 제목 줄에 있다.
    """
    asked = numbers if isinstance(numbers, list) else []
    valid = [n for n in dict.fromkeys(asked) if type(n) is int and 1 <= n <= len(lines)]
    cited = [lines[n - 1] for n in valid[:_MAX_EVIDENCE]]
    source = "\n".join(cited)
    for topic in topics:
        text = text.replace(topic, " ")
    if not cited or not _numbers(text) <= _numbers(source):
        return None, source
    return "memo:" + ",".join(line_mark(line) for line in cited), source


def _clean(value: object, limit: int) -> str:
    return re.sub(r"\s+", " ", value).strip()[:limit].strip() if isinstance(value, str) else ""


def read_reply(reply: str, memo: str, meeting: date) -> Draft:
    """Turn the model's reply into a checked draft.

    모델의 답을 확인한 초안으로 바꾼다.
    """
    try:
        data = json.loads(reply)
    except json.JSONDecodeError as exc:
        # The schema forces JSON, so a broken reply is one cut off at max_tokens.
        # 스키마가 JSON을 강제하므로 깨진 답은 max_tokens에서 잘린 답이다.
        raise DraftCutOffError("reply is not JSON") from exc
    if not isinstance(data, dict):
        raise DraftError("reply is not an object")
    lines = memo_lines(memo)
    agenda = [_clean(item, AGENDA_MAX_CHARS) for item in data.get("agenda") or []]
    agenda = [item for item in agenda if item]
    topics = [item for item in agenda if _squeezed(item) in _squeezed(memo)]
    body: dict[str, list[dict[str, Any]]] = {"content": [], "todos": [], "etc": []}
    for part, rows in body.items():
        for raw in data.get(part) or []:
            text = _clean(raw.get("text"), LINE_MAX_CHARS) if isinstance(raw, dict) else ""
            if not text:
                continue
            evidence, source = _evidence(text, raw.get("lines"), lines, topics)
            row: dict[str, Any] = {"text": text, "evidence": evidence, "by_ai": True}
            if part == "todos":
                department = raw.get("department")
                row["department"] = department if department in DEPARTMENT_ORDER else None
                due = _clean(raw.get("due"), 30)
                said = bool(due) and _squeezed(due) in _squeezed(source)
                row["due"] = due_date(due, meeting) if said else None
            rows.append(row)
    if not any(body.values()):
        raise DraftError("reply is empty")
    return Draft(agenda, MinutesBody.model_validate(body))


def _user_text(memo: str, meeting: date, kind: str, agenda: list[str]) -> str:
    numbered = "\n".join(f"[{n}] {line}" for n, line in enumerate(memo_lines(memo), start=1))
    return "\n".join(
        [
            f"회의 날짜: {meeting.isoformat()} ({_WEEKDAYS[meeting.weekday()]})",
            f"회의 종류: {kind}",
            f"미리 적은 안건: {' / '.join(agenda) if agenda else '(없음)'}",
            "",
            "<memo>",
            numbered.replace("</memo>", ""),
            "</memo>",
        ]
    )


async def write_draft(memo: str, meeting: date, kind: str, agenda: list[str]) -> Draft:
    """One local model call, then the checks.

    로컬 모델을 한 번 부르고 확인한다.
    """
    prompt = (settings.prompts_dir / "minutes_draft.md").read_text(encoding="utf-8").strip()
    reply = await local_llm.chat(
        [
            {"role": "system", "content": prompt},
            {"role": "user", "content": _user_text(memo, meeting, kind, agenda)},
        ],
        temperature=0,
        max_tokens=settings.minutes_draft_max_tokens,
        json_schema=_schema(),
        timeout_s=settings.minutes_draft_timeout_s,
    )
    return read_reply(reply, memo, meeting)
