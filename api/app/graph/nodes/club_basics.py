"""Club-basics node: add the club-basics note to answers about the club itself (ADR-040).

동아리 기본 정보 노드: 동아리 자체를 묻는 답에 기본 정보 노트를 더한다 (ADR-040).
Deterministic regex trigger between fx_context and generate — no model judgment.
fx_context와 generate 사이의 결정적 정규식 트리거 — 모델 판단 없음.

The founding year is key to the service, yet the note can fall outside the top 8
(the reranker reads a wrong premise or other topics as a mismatch). For a question
about the club, the note is added as one more numbered source, so the answer can cite
it. It is read from disk at answer time: one copy, so a web edit shows up at once (two
copies drifted apart before — 2026-12-17, 기본 정보 vs 연혁).
창립 연도는 서비스에서 중요한 정보인데, 노트가 상위 8개 밖으로 밀릴 수 있다(틀린 전제나
다른 주제를 리랭커가 안 맞는다고 본다). 동아리를 묻는 질문이면 노트를 번호 붙은 자료
하나로 더해 답이 인용할 수 있게 한다. 답할 때 파일에서 읽는다: 사본이 하나라 웹에서 고치면
바로 반영된다(사본 둘은 어긋났었다 — 2026-12-17, 기본 정보 vs 연혁).
"""

from __future__ import annotations

import re
from typing import Any

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.graph.state import State
from api.app.ingest.metadata import parse_frontmatter
from api.app.notes.paths import is_restricted, notes_root

log = get_logger(__name__)

_CLUB = r"(?:다정|우리\s*동아리|이\s*동아리|동아리)"
# The club as subject ("다정은 …", "다정이 …"), then what it is or where it came from.
# "다정 세미나는 언제 해?" has no particle after 다정, so it stays out.
# 동아리가 주어("다정은 …", "다정이 …")이고, 그 뒤에 정체나 내력을 묻는다.
# "다정 세미나는 언제 해?"는 다정 뒤에 조사가 없어 걸리지 않는다.
_SUBJECT_ASK = re.compile(
    rf"{_CLUB}\s*(?:은|는|이|가|의)\s.*?"
    r"(?:만들|생겼|생긴|생기|창립|설립|창설|시작(?:됐|된|했|하게\s*됐)|역사|몇\s*년|몇\s*살|어느\s*(?:학교|대학|캠퍼스)"
    r"|무슨\s*동아리|어떤\s*동아리|뭐\s*하는|중앙\s*동아리|승격|이름|유래)"
)
# Words that ask about the club wherever they stand: "다정 창립 연도", "다정 이름 뜻".
# 자리와 상관없이 동아리를 묻는 말: "다정 창립 연도", "다정 이름 뜻".
_DIRECT_ASK = re.compile(
    rf"{_CLUB}\s*(?:창립|설립|창설|역사|몇\s*년|몇\s*살|이름\s*(?:뜻|유래)|소개)"
    r"|(?:창립|설립|창설)\s*(?:연도|년도|일|년)"
)


def asks_about_club(question: str) -> bool:
    """True when the question asks what the club is or where it came from.

    질문이 동아리의 정체나 내력을 물으면 True.
    """
    return bool(_SUBJECT_ASK.search(question) or _DIRECT_ASK.search(question))


def _note_name() -> str:
    return settings.club_basics_note.rsplit("/", 1)[-1]


def club_basics_candidate() -> dict[str, Any] | None:
    """The club-basics note as a reranked-style candidate, or None if unusable.

    기본 정보 노트를 리랭크 후보 모양으로. 쓸 수 없으면 None.
    Only a note every role may read is used: general role, not restricted. The
    frontmatter (with its verifier) never reaches the prompt.
    모든 역할이 읽을 수 있는 노트만 쓴다: general 역할, 제한 아님. frontmatter(확인자 포함)는
    프롬프트에 들어가지 않는다.
    """
    path = notes_root() / settings.club_basics_note
    try:
        meta, body = parse_frontmatter(path.read_text(encoding="utf-8"))
    except OSError:
        log.warning("club_basics_note_unreadable")
        return None
    if meta.get("role", "general") != "general" or is_restricted(meta) or not body.strip():
        log.warning("club_basics_note_skipped")
        return None
    name = _note_name()
    return {
        "payload": {
            "source_file": name,
            "doc_type": meta.get("doc_type", "club_basics"),
            "role": "general",
            "curated": True,
            "locator": "sec",
            "category": "",
            "semester": None,
            "last_modified": "",
            "context_header": f"[문서: {name} | 동아리 기본 정보]",
            "text": body.strip(),
        },
        "score": 0.0,
        "rerank_score": 0.0,
    }


def club_basics_node(state: State) -> dict[str, Any]:
    """Append the club-basics note when the question asks about the club and it is missing.

    동아리를 묻는 질문인데 기본 정보 노트가 자료에 없으면 끝에 붙인다.
    Appended last so the markers of the reranked material stay as they were.
    리랭크 자료의 번호가 그대로 남도록 맨 뒤에 붙인다.
    """
    reranked = state.get("reranked") or []
    question = state.get("question") or state.get("query") or ""
    if not reranked or not asks_about_club(question):
        return {}
    name = _note_name()
    if any(c["payload"].get("source_file") == name for c in reranked):
        return {}
    candidate = club_basics_candidate()
    if candidate is None:
        return {}
    return {"reranked": [*reranked, candidate]}
