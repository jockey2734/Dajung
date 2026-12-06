"""A follow-up rewritten as a standalone question, for the last search retry.

후속 메시지를 독립 질문으로 다시 쓴다 — 마지막 검색 재시도용.

Search and rerank read only the new message, so "6시에 진행됐던 적은 없어?" found
nothing (live 2026-12-06: 0.013) even with the earlier question borrowed, because that
one ("저녁 6시 아니야?") had no topic either. Written as a standalone question it scored
0.995. The local model reads the last two turns and writes one search question.
Its rewrites vary (live 2026-12-06: "더 자세히 얘기해볼래" narrowed to seminars and fell
from 0.986 to 0.436), so the rerank node uses one only after the message and
"earlier question + message" both scored low. The answer model never sees it.
검색과 리랭크는 새 메시지만 읽어서 "6시에 진행됐던 적은 없어?"는 앞 질문을 빌려도
아무것도 못 찾았다(2026-12-06 실측 0.013). 앞 질문("저녁 6시 아니야?")도 주제가 없었기
때문이다. 독립 질문으로 쓰면 0.995였다. 로컬 모델이 마지막 두 턴을 읽고 검색 질문 한
문장을 쓴다. 다시 쓴 질문은 들쭉날쭉해서(2026-12-06 실측: "더 자세히 얘기해볼래"가
세미나로 좁혀져 0.986 → 0.436) 리랭크 노드는 메시지와 "앞 질문 + 메시지"가 모두 낮을
때만 쓴다. 답변 모델은 보지 않는다.
"""

from __future__ import annotations

import re

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.graph.followup import looks_like_followup
from api.app.llm import ollama_client

log = get_logger(__name__)

_PROMPT = """이전 대화에 이어지는 새 메시지를, 이전 대화 없이도 뜻이 통하는 짧은 질문 한
문장(40자 안팎)으로 다시 써라.
- 새 메시지가 가리키는 대상(동아리, 행사, 문서, 학기, 직책 등)만 이전 대화에서 찾아 넣는다.
- 새 메시지의 뜻과 말투를 바꾸지 않는다. 반문("~아니야?", "~없어?")은 그대로 묻는다.
- 이전 답변의 설명이나 표현은 옮기지 않는다.
- 없는 조건이나 사실을 지어내지 않는다. 질문 한 문장만 출력한다.

예시
이전 질문: 신입 환영회는 언제 해? / 새 메시지: 장소는? → 신입 환영회 장소는 어디야?
이전 질문: 개완 사용법 알려줘 / 새 메시지: 몇 도 물이 좋아? → 개완으로 우릴 때 물은 몇 도가 좋아?
이전 질문: 총무 인수인계 내용 알려줘 / 새 메시지: 그럼 학기 초엔? → 총무는 학기 초에 무엇부터 해?

이전 대화:
{turns}

새 메시지: {message}"""
_TURN_CHARS = 300
_MAX_CHARS = 200
_LABEL = re.compile(r"^\s*(?:독립\s*)?(?:질문|검색\s*질문)\s*[:：]\s*")
# Lead-ins copied from the answer despite the prompt (live: "자료에 따르면 다정의 세미나는
# 6 시에 진행된 적이 없어요?" scored 0.143); they name no topic and drag the score down.
# 프롬프트에도 불구하고 답변에서 옮겨 온 첫머리(실측: "자료에 따르면 …" 0.143). 주제가
# 아니라서 점수만 끌어내린다.
_LEAD_IN = re.compile(
    r"^\s*(?:(?:제공된\s*)?자료|이전\s*대화|대화|기록)(?:에\s*따르면|상으로는?|상)\s*,?\s*"
)
_ROLE = {"user": "사용자", "assistant": "다정 AI"}


def _turns(history: list[dict[str, str]]) -> str:
    recent = [item for item in history if item.get("role") in _ROLE][-4:]
    return "\n".join(
        f"{_ROLE[item['role']]}: {' '.join(item['content'].split())[:_TURN_CHARS]}"
        for item in recent
    )


def _clean(reply: str) -> str | None:
    lines = [line for line in reply.strip().splitlines() if line.strip()]
    if not lines:
        return None
    text = _LABEL.sub("", lines[0]).strip().strip("\"'“”‘’").strip()
    text = _LEAD_IN.sub("", text)
    return text if 2 <= len(text) <= _MAX_CHARS else None


def standalone_question(question: str, history: list[dict[str, str]]) -> str | None:
    """The follow-up as a standalone search question, or None (no history, not a
    follow-up, odd output, or the model is down).

    후속 메시지의 독립 검색 질문. 기록이 없거나, 후속이 아니거나, 출력이 이상하거나,
    모델이 내려가 있으면 None.
    """
    if not history or not looks_like_followup(question):
        return None
    try:
        reply = ollama_client.chat_once(
            settings.ollama_base_url,
            settings.router_model,
            _PROMPT.format(turns=_turns(history), message=question.strip()),
            max_tokens=120,
            timeout_s=settings.router_timeout_s,
        )
    except Exception as exc:
        log.warning("condense skipped", error=type(exc).__name__)
        return None
    standalone = _clean(reply)
    # Sizes only: the rewrite carries words from the conversation.
    # 크기만 남긴다: 다시 쓴 질문에 대화 내용이 들어 있다.
    log.info("condense", chars=len(standalone or ""), used=standalone is not None)
    return standalone
