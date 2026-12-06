"""Personal page API: nickname, memory switch, memory view/edit/clear (plan I-1).

개인 페이지 API: 별명, 메모리 스위치, 메모리 보기·수정·비우기 (계획 I-1).
"""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter
from sqlalchemy import delete

from api.app.core.deps import CurrentUser, SessionDep
from api.app.db.models import UserMemory, UserMemoryHistory
from api.app.schemas.auth import UserOut
from api.app.schemas.me import MemoryOut, MemoryUpdate, MeUpdate

router = APIRouter(prefix="/me", tags=["me"])


@router.patch("")
async def update_me(body: MeUpdate, current: CurrentUser, session: SessionDep) -> UserOut:
    """Change the nickname or the memory switch; fields left out stay as they are.

    별명이나 메모리 스위치를 바꾼다. 보내지 않은 필드는 그대로 둔다.
    """
    fields = body.model_fields_set
    if "nickname" in fields:
        current.nickname = body.nickname
    if "memory_enabled" in fields and body.memory_enabled is not None:
        current.memory_enabled = body.memory_enabled
    await session.commit()
    return UserOut.model_validate(current)


@router.get("/memory")
async def read_memory(current: CurrentUser, session: SessionDep) -> MemoryOut:
    memory = await session.get(UserMemory, current.id)
    return MemoryOut(
        content=memory.content if memory is not None else "",
        updated_at=memory.updated_at if memory is not None else None,
        enabled=current.memory_enabled,
    )


@router.put("/memory")
async def write_memory(body: MemoryUpdate, current: CurrentUser, session: SessionDep) -> MemoryOut:
    """Replace the memory, keeping the previous text as the weekly job does.

    메모리를 바꾼다. 주간 잡처럼 바뀌기 전 내용을 남긴다.
    """
    now = datetime.now(UTC)
    memory = await session.get(UserMemory, current.id)
    if memory is None:
        memory = UserMemory(user_id=current.id, content=body.content, updated_at=now)
        session.add(memory)
    else:
        session.add(UserMemoryHistory(user_id=current.id, content=memory.content))
        memory.content = body.content
        memory.updated_at = now
    await session.commit()
    return MemoryOut(content=memory.content, updated_at=now, enabled=current.memory_enabled)


@router.delete("/memory", status_code=204)
async def clear_memory(current: CurrentUser, session: SessionDep) -> None:
    """Remove the memory and its kept previous texts.

    메모리와 남겨 둔 이전 내용을 지운다.
    Clearing is the user's privacy choice, so nothing of it is kept.
    비우기는 사용자의 개인정보 선택이라 아무것도 남기지 않는다.
    """
    await session.execute(delete(UserMemoryHistory).where(UserMemoryHistory.user_id == current.id))
    await session.execute(delete(UserMemory).where(UserMemory.user_id == current.id))
    await session.commit()
