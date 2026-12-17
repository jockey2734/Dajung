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

from typing import Any

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.graph.state import State
from api.app.ingest.metadata import parse_frontmatter
from api.app.notes.paths import is_restricted, notes_root
from api.app.rag.club_question import asks_about_club

log = get_logger(__name__)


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
    """Add the club-basics note to an answer about the club; answer a cut one from it.

    동아리를 묻는 답에 기본 정보 노트를 더한다. 컷으로 끝날 턴은 그 노트로 답하게 한다.
    A turn that scored under the cut ("다정은 2019년에 만들어졌다던데 맞아?" 0.040: the
    reranker reads the false year as a mismatch) goes to generate with the note as its
    only material instead of ending with no answer (운하 2026-12-18). Otherwise the note
    is appended last, so the markers of the reranked material stay as they were.
    컷 아래로 끝날 턴("다정은 2019년에 만들어졌다던데 맞아?" 0.040: 리랭커가 틀린 연도를
    안 맞는다고 읽는다)은 답 없이 끝나는 대신 이 노트만 자료로 generate로 간다 (운하
    2026-12-18). 그 밖에는 노트를 맨 뒤에 붙여 리랭크 자료의 번호가 그대로 남는다.
    """
    question = state.get("question") or state.get("query") or ""
    if not asks_about_club(question):
        return {}
    if state.get("route_after") == "offer_web":
        rescue = club_basics_candidate()
        if rescue is None:
            return {}
        log.info("club_basics_rescue")
        return {"reranked": [rescue], "route_after": "generate", "rerank_borderline": False}
    reranked = state.get("reranked") or []
    if not reranked:
        return {}
    name = _note_name()
    if any(c["payload"].get("source_file") == name for c in reranked):
        return {}
    candidate = club_basics_candidate()
    if candidate is None:
        return {}
    return {"reranked": [*reranked, candidate]}
