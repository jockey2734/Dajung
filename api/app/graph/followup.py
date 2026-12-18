"""Search text for a follow-up message: the question it follows, then the message.

후속 메시지의 검색 문장: 앞 질문 + 그 메시지.

Search and rerank read only the new message, so "더 자세히 길게 설명해봐" alone finds
nothing (live, 2026-12-06: 0.006). Searched with the question before it, it scores 0.986.
The rerank node uses this only after a low score, so standalone questions are untouched.
검색과 리랭크는 새 메시지만 읽어서 "더 자세히 길게 설명해봐"만으로는 아무것도 못 찾는다
(2026-12-06 실측 0.006). 앞 질문과 함께 검색하면 0.986. 리랭크 노드가 점수가 낮을 때만
쓰므로 독립 질문은 그대로다.
"""

from __future__ import annotations

import re

from api.app.core.config import settings

# Openers that point back at the conversation: "그럼 …", "아까 …", "그거 …", and a pick
# from the last answer's list: "그중 첫 번째 …", "두 번째 거는?" (eval F-01, 2026-12-18:
# "그중 첫 번째 차는 우림 온도가 몇 도야?" scored 0.180 alone and was never treated as a
# follow-up; with the previous question 0.418).
# 대화를 되가리키는 첫머리: "그럼 …", "아까 …", "그거 …", 그리고 앞 답의 목록에서 고르는
# 말: "그중 첫 번째 …", "두 번째 거는?" (평가 F-01, 2026-12-18: "그중 첫 번째 차는 우림
# 온도가 몇 도야?"가 혼자 0.180이었고 후속으로 잡히지 않았다. 앞 질문과 함께면 0.418).
_REFERS_BACK = re.compile(
    r"^\s*(?:그럼|그러면|그래서|그리고|그거|그건|그게|그것|이거|이건|저거|아까|방금|위에|위의|"
    r"그\s*중|그\s*가운데|(?:첫|두|세|네|다섯)\s*번째|마지막\s*(?:거|것|꺼)|"
    r"더\s|좀\s*더|다시|계속)"
)
# Asking for more of the same answer, anywhere in the message.
# 같은 답을 더 달라는 말 — 메시지 어디에 있든.
_ASKS_FOR_MORE = re.compile(r"자세히|자세하게|길게")


def _points_back(text: str) -> bool:
    return bool(_REFERS_BACK.match(text)) or bool(_ASKS_FOR_MORE.search(text))


def looks_like_followup(message: str) -> bool:
    """True when the new message leans on the question before it.

    새 메시지가 앞 질문에 기대고 있으면 True.
    """
    text = message.strip()
    return len(text) <= settings.followup_max_chars or _points_back(text)


def followup_search_text(message: str, history: list[dict[str, str]]) -> str | None:
    """The earlier question plus this message, or None when there is nothing to borrow.

    앞 질문 + 이 메시지. 빌릴 앞 질문이 없거나 후속이 아니면 None.
    """
    if not looks_like_followup(message):
        return None
    earlier = [item["content"] for item in history if item.get("role") == "user"]
    if not earlier:
        return None
    # Walk past messages that point back ("더 자세히") to the question they lean on. Length
    # alone does not count here: "회비는 얼마예요?" is short and still a real question.
    # 되가리키는 메시지("더 자세히")는 건너뛰고 기대는 원 질문까지 간다. 여기서는 길이만으로
    # 판단하지 않는다: "회비는 얼마예요?"는 짧아도 진짜 질문이다.
    standalone = [question for question in earlier if not _points_back(question)]
    previous = standalone[-1] if standalone else earlier[-1]
    return f"{previous.strip()} {message.strip()}"
