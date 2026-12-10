"""Pull candidate club facts out of one turn with local qwen (note-suggestions §3).

턴 하나에서 로컬 qwen으로 동아리 사실 후보를 뽑는다 (노트 제안 설계 §3).
Only people's own words (the question and the 👎 reason) count as a source; the
answer is shown for context but is AI text, so a model mistake cannot flow back
into a note. Every candidate is filtered for people's names in code as well.
사람이 직접 쓴 말(질문·👎 이유)만 출처로 친다. 답은 맥락으로만 보인다 — AI 글이라
모델의 실수가 노트로 돌아오지 않게 한다. 후보는 코드에서도 사람 이름을 거른다.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from html import escape

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.llm import ollama_client
from api.app.suggestions.collect import Turn

log = get_logger(__name__)

# A reply wrapped in a code fence, or with text around the JSON array.
# 코드 펜스로 감싸거나 JSON 배열 앞뒤에 글이 붙은 응답.
_ARRAY_RE = re.compile(r"\[.*\]", re.DOTALL)
_MIN_NAME_LEN = 2


@dataclass(frozen=True)
class Fact:
    text: str
    topic: str


def load_prompt() -> str:
    return (settings.prompts_dir / "note_suggestions.md").read_text(encoding="utf-8").strip()


def build_user_text(turn: Turn) -> str:
    """The turn as tagged text; tags in the chat itself are escaped away.

    턴을 태그로 감싼 글. 대화 속 태그는 이스케이프해 무력화한다.
    """
    limit = settings.suggestions_turn_chars
    parts = [
        f"질문 (사람이 씀):\n{escape(turn.question[:limit], quote=False)}",
        f"답 (AI가 씀, 출처 아님):\n{escape(turn.answer[:limit], quote=False)}",
    ]
    if turn.comment:
        parts.append(f"👎 이유 (사람이 씀):\n{escape(turn.comment[:limit], quote=False)}")
    return "<chat>\n" + "\n\n".join(parts) + "\n</chat>"


def parse_facts(reply: str) -> list[Fact]:
    """Facts from the model reply; anything malformed is dropped, never raised.

    모델 응답의 사실들. 형식이 틀린 것은 버리고 예외를 내지 않는다.
    """
    match = _ARRAY_RE.search(reply)
    if match is None:
        return []
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return []
    if not isinstance(data, list):
        return []
    facts: list[Fact] = []
    for item in data:
        if not isinstance(item, dict):
            continue
        text = str(item.get("fact") or "").strip()
        topic = str(item.get("topic") or "").strip()
        if text:
            facts.append(Fact(text, topic))
    return facts


def mentions_a_name(text: str, names: set[str]) -> bool:
    """True when a known person's name (account, nickname or roster) appears.

    아는 사람 이름(계정·별명·명단)이 들어 있으면 True.
    """
    return any(len(name) >= _MIN_NAME_LEN and name in text for name in names)


def extract_facts(turn: Turn, names: set[str]) -> list[Fact]:
    """One local qwen call for one turn; a failed call yields no facts.

    턴 하나에 로컬 qwen 호출 한 번. 호출이 실패하면 사실 없음.
    """
    try:
        reply = ollama_client.chat_once(
            settings.ollama_base_url,
            settings.local_answer_model,
            build_user_text(turn),
            system=load_prompt(),
            max_tokens=settings.max_tokens_suggestions,
            timeout_s=settings.suggestions_timeout_s,
        )
    except Exception as exc:
        log.warning("suggestion extract failed", error=type(exc).__name__)
        return []
    return [fact for fact in parse_facts(reply) if not mentions_a_name(fact.text, names)]
