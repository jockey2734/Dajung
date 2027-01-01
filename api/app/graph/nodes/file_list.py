"""file_list node — answer "which files are there" from metadata (plan J).

file_list 노드 — '어떤 파일이 있나'를 메타데이터로 답한다 (계획 J).
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.graph.state import Route, State
from api.app.rag.file_list import file_list_answer, files_for

log = get_logger(__name__)


def file_list_node(state: State) -> dict[str, Any]:
    """Code-written file list for a file-list question; otherwise hand on to search.

    파일 목록 질문이면 코드가 쓴 파일 목록, 아니면 검색으로 넘긴다.
    `file_list_hit` is written every turn: the checkpointer keeps State across turns.
    체크포인터가 턴 간 State를 보존하므로 `file_list_hit`은 매 턴 쓴다.
    """
    # A create request asks for a file to be made, not for the files that exist
    # (운하 2027-01-01).
    # 제작 요청은 있는 파일을 묻는 게 아니라 파일을 만들어 달라는 말이다
    # (운하 2027-01-01).
    if state.get("route") == Route.CREATE_REQUEST:
        return {"file_list_hit": False}
    question = state.get("question") or state["query"]
    try:
        found = files_for(question, state["user"])
    except Exception as exc:
        log.warning("file_list skipped", error=type(exc).__name__)
        return {"file_list_hit": False}
    if not found or not found[1]:
        return {"file_list_hit": False}
    label, files = found
    answer, sources = file_list_answer(label, files, settings.file_list_max_items)
    # Counts only: file names can carry member names.
    # 개수만 남긴다: 파일 이름에 회원 이름이 있을 수 있다.
    log.info("file_list", files=len(files), shown=len(sources))
    return {"file_list_hit": True, "answer": answer, "model_used": "none", "reranked": sources}


def route_after_file_list(state: State) -> str:
    """Conditional-edge selector: a listed answer goes to cite, the rest to search.

    조건부 엣지 선택자: 목록 답은 cite로, 나머지는 검색으로.
    """
    return "cite" if state.get("file_list_hit") else "kg_expand"
