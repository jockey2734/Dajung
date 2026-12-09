"""Who may see a restricted chunk (layers 2 and the file list share this rule).

restricted 청크를 누가 볼 수 있는지 (2겹째 권한 노드와 자료 목록이 같은 규칙을 쓴다).
Layer 1 (rag/qdrant_store.build_permission_filter) encodes the same three ways in:
not restricted, the user's id in allowed_users, or the user's role in allowed_roles.
Normal members are handled before this by rag/member_scope (ADR-034 amendment).
1겹(rag/qdrant_store.build_permission_filter)도 같은 세 길을 쓴다: restricted가 아님,
allowed_users에 사용자 id, allowed_roles에 사용자 역할. 일반 부원은 그 전에
rag/member_scope가 따로 처리한다 (ADR-034 개정).
"""

from __future__ import annotations

from typing import Any

from api.app.core.roles import OWNER


def may_see(payload: dict[str, Any], user: dict[str, str]) -> bool:
    """True when a non-member user may see this chunk or document.

    일반 부원이 아닌 사용자가 이 청크·문서를 볼 수 있으면 True.
    """
    if user.get("role") == OWNER:
        return True
    if not payload.get("restricted"):
        return True
    if user.get("id") in (payload.get("allowed_users") or []):
        return True
    # A missing role never matches: fail closed.
    # 역할이 없으면 맞지 않는다: 닫는 쪽으로 실패.
    role = user.get("role")
    return bool(role) and role in (payload.get("allowed_roles") or [])
