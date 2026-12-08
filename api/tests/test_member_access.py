"""Normal members cannot reach 집행부 features (ADR-034).

일반 부원은 집행부 기능에 닿지 못한다 (ADR-034).
"""

from __future__ import annotations

import uuid

import pytest
from httpx import Response
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User
from api.tests.conftest import ApiHarness


async def _headers(factory: async_sessionmaker[AsyncSession], role: str) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email=f"{role}@test.local",
            password_hash=hash_password("pw12345678"),
            name="부원",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


def _forbidden(response: Response) -> None:
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden_role"


async def test_member_cannot_list_files(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _forbidden(await client.get("/files", headers=await _headers(factory, "member")))


async def test_member_cannot_upload(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    response = await client.post(
        "/uploads",
        headers=await _headers(factory, "member"),
        files={"files": ("메모.txt", "차 메모".encode(), "text/plain")},
    )
    _forbidden(response)


@pytest.mark.parametrize(
    ("method", "path"),
    [("get", "/pantry"), ("delete", f"/pantry/{uuid.UUID(int=1)}")],
)
async def test_member_cannot_use_the_pantry(
    api_harness: ApiHarness, method: str, path: str
) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory, "member")
    _forbidden(await client.request(method, path, headers=headers))
