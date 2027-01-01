"""Privacy-consent endpoints (webapp-spec S1.5).

개인정보 고지 동의 엔드포인트 (webapp-spec S1.5).
"""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter
from sqlalchemy import select

from api.app.core.deps import CurrentUser, SessionDep
from api.app.db.models import PrivacyConsent
from api.app.schemas.chat import PrivacyConsentRequest, PrivacyConsentResponse

router = APIRouter(tags=["privacy"])

# Changed whenever the notice says something new, so everyone is asked again:
# 2027-01-02 added that the search words of a web search go to NAVER,
# 2027-01-03 the meeting memos, minutes and attendee names (ADR-048, 운하 2027-01-02).
# 안내에 새 내용이 들어갈 때마다 바꿔 모두에게 다시 묻는다: 2027-01-02에 웹 검색의
# 검색어가 네이버로 간다는 문장을, 2027-01-03에 회의 메모·회의록·참석자 이름을
# 더했다 (ADR-048, 운하 2027-01-02).
PRIVACY_POLICY_VERSION = "2027-01-03"


@router.get("/privacy-consent")
async def get_privacy_consent(current: CurrentUser, session: SessionDep) -> PrivacyConsentResponse:
    row = await session.get(PrivacyConsent, (current.id, PRIVACY_POLICY_VERSION))
    return PrivacyConsentResponse(
        consented=row is not None,
        version=PRIVACY_POLICY_VERSION if row is not None else None,
    )


@router.post("/privacy-consent")
async def post_privacy_consent(
    body: PrivacyConsentRequest, current: CurrentUser, session: SessionDep
) -> PrivacyConsentResponse:
    existing = await session.get(PrivacyConsent, (current.id, body.version))
    if existing is None:
        session.add(
            PrivacyConsent(
                user_id=current.id,
                version=body.version,
                created_at=datetime.now(UTC),
            )
        )
        await session.commit()
    current_version = (
        await session.execute(
            select(PrivacyConsent.version).where(
                PrivacyConsent.user_id == current.id,
                PrivacyConsent.version == PRIVACY_POLICY_VERSION,
            )
        )
    ).scalar_one_or_none()
    return PrivacyConsentResponse(
        consented=current_version is not None,
        version=current_version,
    )
