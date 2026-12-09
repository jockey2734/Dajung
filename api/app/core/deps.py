"""Request-scoped auth dependencies.

요청 단위 인증 의존성.

FastAPI verifies signature + expiry from the JWT, then confirms the user
still exists and is active in the DB — forced logout works via status.
FastAPI가 JWT 서명·만료를 검증한 뒤, DB에서 사용자가 존재하고 활성인지
확인한다 — status로 강제 로그아웃이 가능하다 (serving-plan §2).
"""

from __future__ import annotations

import uuid
from typing import Annotated

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.errors import ApiError
from api.app.core.roles import is_executive
from api.app.core.security import decode_access_token
from api.app.db.base import get_session
from api.app.db.models import User
from api.app.role_changes import demote_if_expired

_bearer = HTTPBearer(auto_error=False)

SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def get_checkpointer(request: Request) -> object | None:
    """Return the lifespan-managed LangGraph checkpointer, if configured.

    lifespan에서 관리하는 LangGraph checkpointer를 돌려준다. 없으면 None.
    """
    return getattr(request.app.state, "checkpointer", None)


CheckpointerDep = Annotated[object | None, Depends(get_checkpointer)]


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: SessionDep,
) -> User:
    """Resolve the Bearer token to an active User or raise 401.

    Bearer 토큰을 활성 User로 해석하고, 실패 시 401을 던진다.
    """
    if credentials is None:
        raise ApiError(401, "token_invalid", "인증 토큰이 없습니다.")
    try:
        claims = decode_access_token(credentials.credentials)
    except jwt.ExpiredSignatureError as exc:
        raise ApiError(
            401, "token_expired", "로그인이 만료되었습니다. 다시 로그인해 주세요."
        ) from exc
    except jwt.PyJWTError as exc:
        raise ApiError(401, "token_invalid", "유효하지 않은 인증 토큰입니다.") from exc

    user = await session.get(User, uuid.UUID(claims["sub"]))
    if user is None or user.status != "active":
        raise ApiError(401, "token_invalid", "사용할 수 없는 계정입니다.")
    # A staff term that ran out makes a normal member, not a locked account (ADR-034).
    # 끝난 집행부 임기는 계정을 막지 않고 일반 부원으로 바꾼다 (ADR-034).
    await demote_if_expired(session, user)
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def require_staff(current: CurrentUser) -> User:
    """Require a 집행부 account (owner, president or staff).

    집행부 계정(owner·회장·집행부)을 요구한다. 일반 부원은 거절한다.
    """
    if not is_executive(current.role):
        raise ApiError(403, "forbidden_role", "일반 부원은 이용할 수 없는 기능입니다.")
    return current


StaffUser = Annotated[User, Depends(require_staff)]


async def require_pantry_editor(current: CurrentUser) -> User:
    """Require an account that may change the pantry.

    재고를 바꿀 수 있는 계정을 요구한다.
    Executives always may; a member only when owner or president granted it (ADR-034).
    집행부는 항상, 일반 부원은 owner·회장이 허락한 경우에만 (ADR-034).
    """
    if not is_executive(current.role) and not current.can_edit_pantry:
        raise ApiError(403, "forbidden_role", "재고 편집 권한이 없습니다.")
    return current


PantryEditor = Annotated[User, Depends(require_pantry_editor)]


async def require_admin(current: CurrentUser) -> User:
    """Require owner or president authority.

    owner 또는 president 권한을 요구한다.
    """
    if current.role not in {"owner", "president"}:
        raise ApiError(403, "admin_required", "관리자 권한이 필요합니다.")
    return current


AdminUser = Annotated[User, Depends(require_admin)]


async def require_owner(current: CurrentUser) -> User:
    """Require owner authority.

    owner 권한을 요구한다.
    """
    if current.role != "owner":
        raise ApiError(403, "admin_required", "owner 권한이 필요합니다.")
    return current


OwnerUser = Annotated[User, Depends(require_owner)]
