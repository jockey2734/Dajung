"""Budget originals for 기획부·총무부 and the 회장-only share rule (운하 2027-01-01).

기획부·총무부용 예산 원본과 회장만 공유하는 규칙 (운하 2027-01-01).
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.clock import KST
from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import FileDownload, StaffSemester, User
from api.tests.conftest import ApiHarness

PDF_BYTES = b"%PDF-1.4 test receipt"
THIS_YEAR = datetime.now(KST).year
NEXT_TERM = f"{THIS_YEAR + 1}-1"
OLD_TERM = "2020-1"


@pytest.fixture(autouse=True)
def data_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "data"
    for folder in ("재정", "회원", "사건사고", "uploads", "knowledge", "graph"):
        (root / folder).mkdir(parents=True)
    monkeypatch.setattr(settings, "data_dir", root)
    monkeypatch.setattr(settings, "csv_path", root / "파일목록.csv")
    monkeypatch.setattr(settings, "upload_dir", root / "uploads")
    monkeypatch.setattr(settings, "kg_seeds_path", root / "graph" / "seeds.yaml")
    for name in ("재정/영수증.pdf", "재정/장부.xlsx", "재정/예산안.docx", "회원/회비.xlsx"):
        (root / name).write_bytes(PDF_BYTES)
    (root / "사건사고" / "영수증.pdf").write_bytes(PDF_BYTES)
    (root / "파일목록.csv").write_text(
        "번호,파일명,폴더,상대경로,확장자,카테고리,학기,크기(KB),수정일시,비고\n"
        "1,영수증.pdf,재정,재정/영수증.pdf,pdf,재정/영수증-증빙,2025-1,1,,PII-정제필요\n"
        "2,장부.xlsx,재정,재정/장부.xlsx,xlsx,재정/장부-결산,2025-2,1,,중복사본;PII-정제필요\n"
        "3,예산안.docx,재정,재정/예산안.docx,docx,재정/예산안,2025-2,1,,\n"
        "4,회비.xlsx,회원,회원/회비.xlsx,xlsx,회원/회비,2024,1,,PII-정제필요\n"
        "5,영수증.pdf,사건사고,사건사고/영수증.pdf,pdf,재정/영수증-증빙,2025-1,1,,PII-정제필요\n"
        "6,없음.pdf,재정,재정/없음.pdf,pdf,재정/영수증-증빙,2025-1,1,,PII-정제필요\n",
        encoding="utf-8",
    )
    return root


async def _headers(
    factory: async_sessionmaker[AsyncSession],
    role: str,
    tag: str = "",
    roster: tuple[str, str] | None = None,
    title: str | None = None,
) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email=f"{role}{tag}@test.local",
            password_hash=hash_password("pw12345678"),
            name=f"테스트{tag}",
            role=role,
            title=title,
            status="active",
            profile={},
        )
        session.add(user)
        await session.flush()
        if roster is not None:
            semester, department = roster
            session.add(
                StaffSemester(
                    semester=semester,
                    department=department,
                    member_name=user.name,
                    user_id=user.id,
                )
            )
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def test_budget_departments_list_and_download_with_a_record(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    for tag, department in (("a", "기획부"), ("b", "총무부")):
        headers = await _headers(factory, "staff", tag, (NEXT_TERM, department))
        files = (await client.get("/budget-files", headers=headers)).json()["files"]
        # Newest first; no 예산안 (already in 자료), no 회비, nothing closed or missing.
        # 최근 것부터. 예산안(이미 자료에 있음), 회비, 닫히거나 없는 파일은 나오지 않는다.
        assert [(f["name"], f["semester"]) for f in files] == [
            ("장부.xlsx", "2025-2"),
            ("영수증.pdf", "2025-1"),
        ]
        assert "path" not in files[0]
        resp = await client.get(f"/budget-files/{files[1]['id']}/download", headers=headers)
        assert resp.status_code == 200
        assert resp.content == PDF_BYTES
        assert resp.headers["cache-control"] == "no-store"
    async with factory() as session:
        rows = (await session.execute(select(FileDownload))).scalars().all()
    assert [(r.kind, r.file_name) for r in rows] == [("document", "영수증.pdf")] * 2


async def test_owner_and_president_need_no_roster_row(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    for role in ("owner", "president"):
        resp = await client.get("/budget-files", headers=await _headers(factory, role))
        assert len(resp.json()["files"]) == 2


@pytest.mark.parametrize(
    ("roster", "title"),
    [
        ((NEXT_TERM, "홍보부"), None),
        ((OLD_TERM, "총무부"), None),
        # A title alone opens nothing: it is display only.
        # 직책만으로는 열리지 않는다. 표시용이다.
        (None, "총무부장"),
    ],
)
async def test_other_staff_see_nothing_and_get_404(
    api_harness: ApiHarness, roster: tuple[str, str] | None, title: str | None
) -> None:
    client, factory, _ = api_harness
    owner = await _headers(factory, "owner")
    file_id = (await client.get("/budget-files", headers=owner)).json()["files"][0]["id"]
    staff = await _headers(factory, "staff", "x", roster, title)
    assert (await client.get("/budget-files", headers=staff)).json() == {"files": []}
    resp = await client.get(f"/budget-files/{file_id}/download", headers=staff)
    assert resp.status_code == 404
    async with factory() as session:
        assert (await session.execute(select(FileDownload))).scalars().all() == []


async def test_members_are_refused_even_with_a_roster_row(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    member = await _headers(factory, "member", roster=(NEXT_TERM, "총무부"))
    assert (await client.get("/budget-files", headers=member)).status_code == 403
    assert (await client.get("/budget-files/x/download", headers=member)).status_code == 403


async def test_only_the_president_shares_personal_data_files(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _headers(factory, "owner")
    president = await _headers(factory, "president")
    body = {"path": "회원/회비.xlsx"}

    async def can_share(headers: dict[str, str], folder: str) -> dict[str, bool]:
        resp = await client.get(f"/admin/shared-files/browse?path={folder}", headers=headers)
        return {f["name"]: f["can_share"] for f in resp.json()["files"]}

    assert await can_share(owner, "재정") == {
        "영수증.pdf": False,
        "장부.xlsx": False,
        "예산안.docx": True,
    }
    assert await can_share(president, "회원") == {"회비.xlsx": True}
    refused = await client.post("/admin/shared-files", json=body, headers=owner)
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "president_only"
    # An untagged file is still the owner's to share.
    # 태그 없는 파일은 여전히 owner도 공유한다.
    plain = await client.post(
        "/admin/shared-files", json={"path": "재정/예산안.docx"}, headers=owner
    )
    assert plain.status_code == 201
    shared = await client.post("/admin/shared-files", json=body, headers=president)
    assert shared.status_code == 201
