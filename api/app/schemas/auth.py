"""Auth request/response schemas — contract per serving-plan §1.

인증 요청/응답 스키마 — serving-plan §1 계약.
"""

from __future__ import annotations

import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class SignupRequest(BaseModel):
    email: EmailStr
    # bcrypt truncates beyond 72 bytes — cap it explicitly.
    # bcrypt는 72바이트 초과를 자른다 — 명시적으로 상한을 둔다.
    password: str = Field(min_length=8, max_length=72)
    name: str = Field(min_length=1, max_length=100)
    invitation_code: str = Field(min_length=1, max_length=100)


class SignupResponse(BaseModel):
    user_id: uuid.UUID


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    name: str
    nickname: str | None = None
    # Job title (회장, 총무부장 …), shown on the personal page.
    # 직책(회장, 총무부장 등). 개인 페이지에 보인다.
    title: str | None = None
    role: str
    must_change_password: bool
    memory_enabled: bool = True
    # Members only: owner or president let this member edit the pantry (ADR-034).
    # 일반 부원 전용: owner·회장이 이 부원에게 재고 편집을 허락했다 (ADR-034).
    can_edit_pantry: bool = False


class SigninRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class SigninResponse(BaseModel):
    access_token: str
    user: UserOut


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    new_password: str = Field(min_length=8, max_length=72)
