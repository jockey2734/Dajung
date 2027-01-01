"""Deterministic consent prompt after exhausted low-confidence RAG.

저신뢰 RAG 재시도 소진 뒤 반환하는 결정적 동의 요청.
"""

from __future__ import annotations

import re
from typing import Any

from api.app.core.roles import is_executive
from api.app.graph.state import State
from api.app.llm.chat_backend import web_open_to

OFFER_WEB_MESSAGE = "문서 검색에 실패했습니다. 웹 검색을 시도해보시겠습니까?"
# Where this asker has no web search there is nothing to offer (운하 2027-01-02: the
# offer goes to everyone who can use web search). The reply says where to ask instead
# (eval U6 2026-12-18: "no material" alone scored 3, "no material + where to go" is a
# 4; wording 운하 2026-12-19). Members ask 집행부; 집행부 check with the person in
# charge and upload what they learn.
# 이 사람에게 웹 검색이 없으면 제안할 것도 없다 (운하 2027-01-02: 제안은 웹 검색을 쓸
# 수 있는 모두에게 간다). 대신 어디에 물어볼지 알려 준다 (평가 U6 2026-12-18: "자료
# 없음"만은 3점, 갈 곳까지 알려 주면 4점. 문구 운하 2026-12-19). 부원은 집행부에게,
# 집행부는 담당자에게 확인하고 자료를 올린다.
LOCAL_NO_DOCS_MEMBER_MESSAGE = (
    "관련 자료를 찾지 못했어요. 동아리 일이라면 집행부에게 물어봐 주세요."
)
LOCAL_NO_DOCS_STAFF_MESSAGE = (
    "관련 자료를 찾지 못했어요. 아직 올라온 자료가 없을 수 있어요. "
    "담당 부서나 회장에게 확인한 뒤 자료를 올려 주세요."
)

# A cut turn that asked for a pick, or named nothing, gets a re-ask instead of "no
# material": eval 2026-12-16/17 (F-03, F-04, R-09, R-10) — "그거 있잖아 그거",
# "뭐가 맛있어? 추천해줘" scored 0.003–0.007, so there was never a note to find; the
# question needs the asker's taste or topic. Fixed text: a pick without a taste would
# be made up. Only cut turns use these, so answered questions cannot change.
# 컷으로 끝난 턴이 골라 달라는 말이거나 가리키는 게 없으면 "자료 없음" 대신 되묻는다:
# 평가 2026-12-16·17 (F-03, F-04, R-09, R-10) — "그거 있잖아 그거", "뭐가 맛있어?
# 추천해줘"는 0.003~0.007이라 찾을 노트가 처음부터 없었다. 묻는 사람의 취향이나 주제가
# 있어야 한다. 고정 문구다: 취향 없이 고르면 지어내게 된다. 컷 턴에만 쓰므로 답을 받던
# 질문은 바뀔 수 없다.
RECOMMEND_REASK_MESSAGE = (
    "어떤 걸 좋아하시는지 알려 주시면 정리 노트에서 찾아 드릴게요. "
    "예: 좋아하는 맛(산뜻함·고소함·진함), 차 종류(녹차·홍차·우롱차·보이차) 또는 커피, "
    "카페인이 괜찮은지."
)
VAGUE_REASK_MESSAGE = (
    "무엇을 찾으시는지 조금만 더 알려 주세요. "
    "예: 차·커피 이름, 우리는 법, 보관법, 동아리 기본 정보."
)
# "Where do I start" with a drink counts too (eval H-02, 2026-12-18: "나 차가 처음인데
# 뭐부터 마셔보면 좋을까?" scored 0.028). It needs a drinking verb or a drink word, so
# "인수인계 뭐부터 해야 해?" is not taken for a tea pick.
# 마실 것을 "뭐부터" 고를지도 포함한다 (평가 H-02, 2026-12-18: "나 차가 처음인데 뭐부터
# 마셔보면 좋을까?"가 0.028). 마시는 말이나 차·커피 말이 있어야 해서 "인수인계 뭐부터
# 해야 해?"는 차 고르기로 보지 않는다.
_RECOMMEND = re.compile(
    r"추천|뭐\s*(?:마실까|마셔|마시지|먹을까)|뭐가\s*맛있|뭘\s*마실|골라\s*(?:줘|주세요|줄래)|"
    r"(?:뭐|뭘|무엇|무슨\s*차|어떤\s*(?:차|거|걸|원두))\s*(?:부터|먼저)\s*(?:마셔|마실|마시)|"
    r"처음인데.{0,20}(?:마셔|마실|마시)|입문\S*\s*(?:차|커피|원두)"
)
# Pointing words and fillers; a question left with nothing else names no topic.
# 가리키는 말과 군말. 이것을 빼고 남는 게 없으면 주제가 없는 질문이다.
_POINTER = re.compile(r"그거|저거|이거|그게|저게|그것|저것|그\s*뭐|뭐였지|뭐더라|있잖아")
_FILLER = re.compile(
    r"그거|저거|이거|그게|저게|그것|저것|뭐였지|뭐더라|뭐였더라|있잖아|뭐지|뭐야|그|저|"
    r"음+|어+|아+|흠+|저기|혹시|다정아|[\s.,!?~…ㅎㅋ]"
)


def reask_message(question: str) -> str | None:
    """The re-ask for a cut turn that asked for a pick or named no topic, else None.

    컷 턴이 골라 달라는 말이거나 주제가 없으면 되묻는 문구, 아니면 None.
    """
    if _RECOMMEND.search(question):
        return RECOMMEND_REASK_MESSAGE
    if _POINTER.search(question) and len(_FILLER.sub("", question)) <= 2:
        return VAGUE_REASK_MESSAGE
    return None


def local_no_docs_message(user: dict[str, str] | None) -> str:
    """The "no material" reply for the asker's role: members are pointed to 집행부.

    묻는 사람의 역할에 맞는 "자료 없음" 답. 부원은 집행부에게 묻도록 안내한다.
    A turn without a user (CLI) is an operator's, so it gets the 집행부 wording.
    사용자가 없는 턴(CLI)은 운영자의 것이라 집행부 문구를 쓴다.
    """
    role = (user or {}).get("role")
    if role is not None and not is_executive(role):
        return LOCAL_NO_DOCS_MEMBER_MESSAGE
    return LOCAL_NO_DOCS_STAFF_MESSAGE


def offer_web_node(state: State) -> dict[str, Any]:
    """End the RAG turn: a re-ask for a pick or a topic-less question, else a web-search
    offer (or "no material" where this asker has no web search).

    RAG 턴을 끝낸다: 골라 달라는 말이나 주제 없는 질문이면 되묻고, 아니면 웹 검색을
    제안한다(이 사람에게 웹 검색이 없으면 "자료 없음").
    """
    assert "query" in state
    reask = reask_message(state.get("question") or state["query"])
    if reask is not None:
        return {"answer": reask, "model_used": "none", "citations": []}
    if not web_open_to(state.get("user")):
        return {
            "answer": local_no_docs_message(state.get("user")),
            "model_used": "none",
            "citations": [],
        }
    return {
        "answer": OFFER_WEB_MESSAGE,
        "model_used": "none",
        "offer": "web_search",
        "citations": [],
    }
