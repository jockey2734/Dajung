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


# A form instruction closing the question: "두 줄로만 설명해줘", "간단히 설명해줘",
# "세 줄로 요약해줘". Eval 2026-12-16/17 (live rerank): "백차가 뭔지 두 줄로만 설명해줘"
# 0.157 (under the 0.2 cut, so no answer) vs 0.806 without the tail; "우롱차가 뭐야?
# 간단히 설명해줘" 0.378 vs 0.726. A form word is required, so a plain "설명해줘" stays.
# "비교" keeps its verb and loses only the form words: with the whole tail gone,
# "정산소종·금준미·전홍을 각각 한 줄로만 비교해줘" pushed the 전홍 note out of the top 8;
# "…전홍을 비교해줘." scores 0.976 with all three notes in.
# 질문 끝의 형식 지시: "두 줄로만 설명해줘", "간단히 설명해줘", "세 줄로 요약해줘".
# 평가 2026-12-16·17 (라이브 리랭크): "백차가 뭔지 두 줄로만 설명해줘" 0.157(컷 0.2 아래라
# 답 없음), 꼬리를 떼면 0.806. "우롱차가 뭐야? 간단히 설명해줘" 0.378, 떼면 0.726. 형식
# 단어가 있어야 떼므로 그냥 "설명해줘"는 남는다. "비교"는 동사를 남기고 형식 단어만 뗀다:
# 꼬리를 통째로 떼면 "정산소종·금준미·전홍을 각각 한 줄로만 비교해줘"에서 전홍 노트가 상위
# 8개 밖으로 밀렸다. "…전홍을 비교해줘."는 0.976에 세 노트가 다 들어온다.
_FORM_WORD = (
    r"(?:(?:각각\s*)?(?:한|두|세|네|다섯|\d+)\s*(?:줄|문장|단어)(?:로|으로)?\s*(?:만)?"
    r"|간단히|간단하게|짧게|간략히|간략하게|자세히|자세하게|쉽게|표로|리스트로|목록으로)"
)
_FORM_TAIL = re.compile(
    rf"\s*(?:{_FORM_WORD}\s*)+(?:설명|정리|요약|말)\s*"
    r"(?:해\s*(?:줘요?|주세요|줄래요?|봐요?)|하라|해)?\s*[?.!~]*\s*$"
)
_FORM_BEFORE_COMPARE = re.compile(rf"(?:{_FORM_WORD}\s*)+(?=비교)")
# A greeting opening the question: "안녕하세요!", "다정아 반가워~". Measured live
# 2026-12-17: "안녕하세요! 서호용정은 몇 도 물로 우려요?" 0.464 vs 0.709 without it.
# Only the vocative "다정아" goes: "다정은 …", "다정이 뭐야?" keep the club name.
# 질문 앞의 인사: "안녕하세요!", "다정아 반가워~". 2026-12-17 실측: "안녕하세요! 서호용정은
# 몇 도 물로 우려요?" 0.464, 떼면 0.709. 부르는 말 "다정아"만 뗀다: "다정은 …",
# "다정이 뭐야?"의 동아리 이름은 남긴다.
_GREETING_HEAD = re.compile(
    r"^\s*(?:다정아[\s,!~.]*)?"
    r"(?:(?:안녕(?:하세요|하십니까)?|반가워요?|반갑습니다|하이)(?=[\s,!~.^ㅎㅋ]|$)[\s,!~.^ㅎㅋ]*)?"
)


def strip_request_phrase(question: str) -> str:
    """Drop an opening greeting, a closing form instruction and a trailing request
    phrase; keep the question if nothing would be left.

    앞의 인사, 끝의 형식 지시와 요청 문구를 뗀다. 떼고 남는 게 없으면 질문을 그대로 둔다.
    """
    topic = _GREETING_HEAD.sub("", question, count=1)
    topic = _FORM_TAIL.sub("", topic)
    topic = _FORM_BEFORE_COMPARE.sub("", topic)
    topic = _REQUEST_TAIL.sub("", topic).strip()
    return topic or question
