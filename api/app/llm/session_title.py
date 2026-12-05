"""Short chat titles for the sidebar, made from the question alone.

사이드바에 보일 짧은 대화 제목. 질문만으로 만든다.
운하, 2026-12-05: auto titles had no spaces ("회비자료찾아드리기불가능") or said the
answer failed ("…방법 없음"), because the prompt also gave the model the answer, which
is often "자료를 찾지 못했습니다". The prompt now has the question only, and a title
that still looks wrong is dropped so the chat keeps its first-question title.
운하 2026-12-05: 자동 제목이 띄어쓰기 없이 나오거나("회비자료찾아드리기불가능") 답이
실패했다고 썼다("…방법 없음"). 프롬프트에 답까지 줬는데 답이 '자료를 찾지 못했습니다'인
경우가 많았기 때문이다. 이제 프롬프트에는 질문만 넣고, 그래도 이상한 제목은 버려서
대화가 첫 질문으로 만든 제목을 유지한다.
"""

from __future__ import annotations

import re

from api.app.core.config import settings
from api.app.llm import chat_backend
from api.app.llm.stray_words import stray_words

_PROMPT = (
    "아래 질문이 대화 목록에 보일 짧은 제목을 지어라.\n"
    "- 질문의 주제를 2~5단어로 줄인 명사구로 쓴다.\n"
    "- 단어 사이는 띄어 쓴다.\n"
    "- 답을 쓰지 않고, 질문에 없는 내용을 넣지 않는다.\n"
    "- 따옴표·마침표 없이 제목 한 줄만 출력한다.\n\n"
    "예시\n"
    "질문: 개완으로 녹차 우리는 법 알려줘\n제목: 개완 녹차 우리는 법\n"
    "질문: 다음 학기 회비는 얼마로 정해?\n제목: 다음 학기 회비 금액\n"
    "질문: 24-2 예산안에서 간식비 얼마였어?\n제목: 24-2 예산안 간식비\n\n"
    "질문: {question}\n제목:"
)
_QUESTION_CHARS = 300
# Longer than this with no space is a run-together title ("회비자료찾아드리기불가능").
# 이보다 길면서 띄어쓰기가 없으면 붙여 쓴 제목이다.
_MAX_UNSPACED = 6
# Words that say the answer failed; allowed only when the question used them.
# 답이 실패했다는 말. 질문에 있던 경우에만 허용한다.
_FAILURE_WORDS = ("못", "실패", "없", "찾지", "불가", "오류")
# Numbers such as the semester code "25-1" must stay as the question wrote them.
# 학기 표기 "25-1" 같은 숫자는 질문에 쓴 그대로여야 한다.
_NUMBER = re.compile(r"\d+(?:-\d+)*")
# This many one-letter words means the title was split letter by letter ("다 과 비").
# 한 글자 단어가 이만큼이면 제목이 글자마다 끊긴 것이다("다 과 비").
_MAX_ONE_LETTER_WORDS = 2
_PREFIX = "제목:"
_EDGE_CHARS = " \"'“”‘’「」.。!?"


def title_prompt(question: str) -> str:
    return _PROMPT.format(question=question[:_QUESTION_CHARS])


def clean_title(raw: str, question: str, limit: int) -> str:
    """The model's title tidied up, or "" when it should not be used.

    모델 제목을 다듬은 것. 쓰면 안 되는 제목이면 "".
    """
    lines = [line.strip() for line in raw.strip().splitlines() if line.strip()]
    title = lines[0] if lines else ""
    if title.startswith(_PREFIX):
        title = title[len(_PREFIX) :]
    title = title.strip(_EDGE_CHARS)
    if not title or len(title) > limit:
        return ""
    if " " not in title and len(title) > _MAX_UNSPACED:
        return ""
    if any(word in title and word not in question for word in _FAILURE_WORDS):
        return ""
    if stray_words(title, question):
        return ""
    if not set(_NUMBER.findall(title)) <= set(_NUMBER.findall(question)):
        return ""
    if sum(len(word) == 1 for word in title.split()) > _MAX_ONE_LETTER_WORDS:
        return ""
    return title


def make_title(question: str, limit: int) -> str:
    """One model call for a title from the question; "" on any failure.

    질문으로 제목을 만드는 모델 호출 1회. 어떤 실패든 "".
    """
    try:
        raw = chat_backend.complete(
            settings.model_haiku, [], title_prompt(question), settings.max_tokens_header
        )
    except Exception:
        return ""
    return clean_title(str(raw), question, limit)
