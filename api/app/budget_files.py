"""Budget originals with personal data, open to 기획부 and 총무부 (운하 2027-01-01, ADR-042).

개인정보가 든 예산·회계 원본. 기획부와 총무부에 연다 (운하 2027-01-01, ADR-042).

운하: "files for budget need to be opened to 기획부 and 총무부. other files need to be
shared by the president." These receipts and ledgers are tagged `PII-정제필요`, so they
are never indexed and no answer can quote them; this is their only way out.
The department comes from the semester roster row linked to the account, never from a
name or a job title. No link means no access.
영수증과 장부에는 `PII-정제필요` 태그가 있어 색인하지 않고, 어떤 답에도 나오지 않는다.
나가는 길은 여기뿐이다. 부서는 계정과 연결된 학기별 명단 줄에서만 읽고, 이름이나
직책으로 짐작하지 않는다. 연결이 없으면 닫힌다.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.config import settings
from api.app.core.roles import OWNER, PRESIDENT, STAFF
from api.app.db.models import StaffSemester, User
from api.app.downloads import has_personal_data, stored_file
from api.app.ingest.metadata import doc_id_for, load_csv_index
from api.app.roster import semester_expiry

BUDGET_DEPARTMENTS = frozenset({"기획부", "총무부"})
# The file list's top category for money matters (예산안, 장부-결산, 영수증-증빙).
# 파일 목록에서 돈에 관한 대분류 (예산안, 장부-결산, 영수증-증빙).
BUDGET_CATEGORY = "재정/"


@dataclass(frozen=True)
class BudgetFile:
    id: str
    path: Path
    category: str
    semester: str | None


async def may_see_budget(session: AsyncSession, user: User) -> bool:
    """Owner, 회장, and staff whose linked roster row says 기획부 or 총무부.

    owner, 회장, 그리고 연결된 명단 줄의 부서가 기획부나 총무부인 집행부.
    A row counts until its term ends, the same end date as the account term. A row for
    the coming semester counts at once, so the next 총무부 can read up before it starts.
    명단 줄은 계정 임기와 같은 날까지 유효하다. 다음 학기 줄도 바로 유효해서, 다음
    총무부가 학기 시작 전에 미리 볼 수 있다.
    """
    if user.role in (OWNER, PRESIDENT):
        return True
    if user.role != STAFF:
        return False
    rows = (
        await session.execute(
            select(StaffSemester.semester, StaffSemester.department).where(
                StaffSemester.user_id == user.id
            )
        )
    ).all()
    now = datetime.now(UTC)
    return any(
        department.strip() in BUDGET_DEPARTMENTS and semester_expiry(semester) > now
        for semester, department in rows
    )


def budget_files() -> list[BudgetFile]:
    """Budget files tagged as personal data that are on disk, newest semester first.

    개인정보 태그가 붙은 예산·회계 파일 중 디스크에 있는 것, 최근 학기부터.
    Untagged budget files (예산안) are indexed and already in the 자료 list.
    태그 없는 예산안은 색인되어 이미 자료 목록에 있다.
    """
    found: list[BudgetFile] = []
    for key, row in load_csv_index(settings.csv_path).items():
        if not row.category.startswith(BUDGET_CATEGORY) or not has_personal_data(row):
            continue
        # stored_file repeats every path check: closed folders, links, file kind.
        # stored_file이 경로 검사를 모두 다시 한다: 닫힌 폴더, 링크, 파일 형식.
        path = stored_file(key)
        if path is not None:
            found.append(BudgetFile(doc_id_for(key), path, row.category, row.semester or None))
    found.sort(key=lambda f: f.path.name)
    found.sort(key=lambda f: f.semester or "", reverse=True)
    return found


def budget_file(file_id: str) -> BudgetFile | None:
    return next((f for f in budget_files() if f.id == file_id), None)
