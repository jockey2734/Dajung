"""Privacy-consent route tests.

개인정보 동의 라우트 테스트.
"""

from __future__ import annotations

from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User
from api.app.routes.privacy import PRIVACY_POLICY_VERSION
from api.tests.conftest import ApiHarness


async def _headers(factory: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email="staff@test.local",
            password_hash=hash_password("pw12345678"),
            name="스태프",
            role="staff",
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def test_privacy_consent_round_trip(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory)

    resp = await client.get("/privacy-consent", headers=headers)
    assert resp.status_code == 200
    assert resp.json() == {"consented": False, "version": None}

    resp = await client.post(
        "/privacy-consent",
        json={"version": PRIVACY_POLICY_VERSION},
        headers=headers,
    )
    assert resp.status_code == 200
    assert resp.json() == {"consented": True, "version": PRIVACY_POLICY_VERSION}

    resp = await client.get("/privacy-consent", headers=headers)
    assert resp.json() == {"consented": True, "version": PRIVACY_POLICY_VERSION}


async def test_privacy_consent_requires_auth(api_harness: ApiHarness) -> None:
    client, *_ = api_harness
    assert (await client.get("/privacy-consent")).status_code == 401


def test_the_web_app_asks_for_the_same_version() -> None:
    # Everyone is asked again when the notice changes (운하 2027-01-02: web search words
    # go to NAVER). Both sides must name the same version, or the prompt never closes.
    # 안내가 바뀌면 모두에게 다시 묻는다 (운하 2027-01-02: 웹 검색의 검색어가 네이버로
    # 간다). 두 쪽이 같은 버전을 적어야 한다. 다르면 동의 창이 닫히지 않는다.
    assert PRIVACY_POLICY_VERSION == "2027-01-02"
    web = Path(__file__).parents[2] / "web" / "src" / "lib" / "privacy-consent.ts"
    assert f'PRIVACY_POLICY_VERSION = "{PRIVACY_POLICY_VERSION}"' in web.read_text(encoding="utf-8")
