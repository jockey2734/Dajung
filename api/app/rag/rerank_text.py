"""Text the reranker scores: the question without a trailing request phrase.

리랭커가 점수를 매기는 문장: 끝의 요청 문구를 뗀 질문.

"회비 관련 자료 알려줘" asks for material about 회비; the reranker reads the
request wording as part of the topic and scores every chunk low (live, 2026-12-05:
0.174 as asked vs 0.671 for "회비"). Only rerank uses this; search and the answer
model still see the question as asked.
"회비 관련 자료 알려줘"는 회비 자료를 달라는 말인데, 리랭커는 요청 문구까지 주제로 읽어
모든 청크를 낮게 매긴다 (2026-12-05 실측: 그대로 0.174, "회비" 0.671). 리랭크만 이것을
쓰고, 검색과 답변 모델은 묻는 그대로의 질문을 본다.
"""

from __future__ import annotations

import re

# "관련", "에 대해", "에 대한" … linking the topic to the request.
# 주제와 요청을 잇는 "관련", "에 대해", "에 대한" 등.
_RELATION = r"(?:(?:에\s*)?(?:관련된|관련|대한|대해서|대해)\s*)"
_MATERIAL = r"(?:(?:자료|정보|내용|문서|파일)\s*)"
_ASK = (
    r"(?:좀\s*)?(?:알려\s*(?:줘요?|주세요|줄래요?|주실래요?)"
    r"|보여\s*(?:줘요?|주세요)|찾아\s*(?:줘요?|주세요))"
)
# "있어?" only after a material word ("자료 있어?"), so "재미있어?" stays whole.
# "있어?"는 자료 단어 뒤에서만 ("자료 있어?") — "재미있어?"는 그대로 둔다.
_HAVE = r"(?:있어요?|있나요|있니|있을까요?)"
# "뭐가 있어?", "뭐뭐 있어?", "어떤 게 있어?" (live 2026-12-07: "총무가 할 일 뭐가 있어?"
# 0.108 as asked, 0.610 without). Only 은/는 go with it: a noun can end in 이 or 가.
# "뭐가 있어?", "뭐뭐 있어?", "어떤 게 있어?" (2026-12-07 실측: "총무가 할 일 뭐가
# 있어?" 그대로 0.108, 떼면 0.610). 은/는만 같이 뗀다: 명사가 이·가로 끝날 수 있다.
_WHAT_IS_THERE = r"(?:(?:에는|은|는)?\s*(?:뭐\s*(?:가|뭐)?|어떤\s*(?:게|것|거)|무엇이)\s*)"
_REQUEST_TAIL = re.compile(
    rf"\s*(?:{_RELATION}?{_MATERIAL}?{_ASK}"
    rf"|{_RELATION}?{_MATERIAL}{_HAVE}"
    rf"|{_WHAT_IS_THERE}{_HAVE}"
    rf"|{_RELATION}{_MATERIAL}?)"
    r"\s*[?.!~]*\s*$"
)


def strip_request_phrase(question: str) -> str:
    """Drop a trailing request phrase; keep the question if nothing would be left.

    끝의 요청 문구를 뗀다. 떼고 남는 게 없으면 질문을 그대로 둔다.
    """
    topic = _REQUEST_TAIL.sub("", question).strip()
    return topic or question
