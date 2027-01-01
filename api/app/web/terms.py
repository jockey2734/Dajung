"""The words sent to the search engine for a web question (운하 2027-01-02).

웹 질문에서 검색 엔진으로 보내는 검색어 (운하 2027-01-02).
A first question is searched as written, with no model call. A question that follows
another may point back at it ("거기 주차 돼?"), so the local model writes the search
words once, reading the earlier question. Contact details never go out.
첫 질문은 모델 호출 없이 적힌 그대로 검색한다. 다른 질문에 이어진 질문은 앞 질문을
가리킬 수 있어서("거기 주차 돼?") 로컬 모델이 앞 질문을 읽고 검색어를 한 번 쓴다.
연락처는 밖으로 나가지 않는다.
"""

from __future__ import annotations

import re

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.core.pii import ACCOUNT_MASK, EMAIL_MASK, PHONE_MASK, STUDENT_ID_MASK, mask_pii
from api.app.graph.history import latest_user_question
from api.app.llm import local_llm
from api.app.rag.rerank_text import strip_request_phrase

log = get_logger(__name__)

_PROMPT = """새 질문을 웹 검색창에 넣을 검색어 한 줄로 바꿔라.
- 새 질문이 찾는 것을 가리키는 낱말만 쓴다. 문장으로 쓰지 않는다.
- 새 질문이 "그거", "거기"처럼 앞 질문을 가리키거나 대상이 빠져 있으면,
  그 대상만 직전 질문에서 찾아 넣는다.
- 새 질문만으로 뜻이 통하면 직전 질문의 말을 넣지 않는다.
- 전화번호, 이메일, 학번, 계좌번호는 넣지 않는다.
- 없는 조건을 지어내지 않는다. 검색어 한 줄만 출력한다.

예시
직전 질문: 성수동 로스터리 카페 알려줘 / 새 질문: 거기 주차 돼? → 성수동 로스터리 카페 주차
직전 질문: 게이샤 원두가 뭐야? / 새 질문: 가격은 얼마쯤 해? → 게이샤 원두 가격
직전 질문: 오늘 서울 날씨 어때? / 새 질문: 올해 서울 카페쇼 일정 알려줘 → 올해 서울 카페쇼 일정

직전 질문: {previous}
새 질문: {message}"""
_PREVIOUS_CHARS = 300
_MAX_CHARS = 100
_LABEL = re.compile(r"^\s*(?:웹\s*)?검색어\s*[:：]\s*")
_MASKS = re.compile(
    "|".join(re.escape(mask) for mask in (STUDENT_ID_MASK, PHONE_MASK, ACCOUNT_MASK, EMAIL_MASK))
)


def _safe(text: str) -> str:
    """One line with contact details taken out, within the length the search takes.

    연락처를 뺀 한 줄. 검색이 받는 길이 안으로 줄인다.
    """
    line = " ".join(_MASKS.sub(" ", mask_pii(text)).split())
    if len(line) <= _MAX_CHARS:
        return line
    cut = line.rfind(" ", 0, _MAX_CHARS)
    return line[: cut if cut > _MAX_CHARS // 2 else _MAX_CHARS].strip()


def _written(reply: str) -> str | None:
    lines = [line for line in reply.strip().splitlines() if line.strip()]
    if not lines:
        return None
    text = _LABEL.sub("", lines[0]).strip().strip("\"'“”‘’`").strip()
    return text if 2 <= len(text) <= 2 * _MAX_CHARS else None


def search_words(question: str, history: list[dict[str, str]]) -> str:
    """The search words for `question`; '' when nothing is left to search.

    `question`의 검색어. 검색할 말이 남지 않으면 ''.
    """
    asked = strip_request_phrase(" ".join(question.split()))
    previous = latest_user_question(history)
    if previous is None:
        return _safe(asked)
    try:
        reply = local_llm.chat_once(
            _PROMPT.format(previous=previous[:_PREVIOUS_CHARS], message=question.strip()),
            max_tokens=60,
            timeout_s=settings.router_timeout_s,
        )
    except Exception as exc:
        log.warning("web search words skipped", error=type(exc).__name__)
        return _safe(asked)
    written = _written(reply)
    # Sizes only: the words come from the person's question.
    # 크기만 남긴다: 검색어는 그 사람의 질문에서 나온다.
    log.info("web search words", chars=len(written or ""), used=written is not None)
    return _safe(written if written is not None else asked)
