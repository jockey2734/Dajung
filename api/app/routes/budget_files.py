"""예산·회계 파일 on 자료: the list and the download (운하 2027-01-01, ADR-042).

자료의 예산·회계 파일: 목록과 내려받기 (운하 2027-01-01, ADR-042).
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Response
from starlette.concurrency import run_in_threadpool

from api.app.budget_files import budget_file, budget_files, may_see_budget
from api.app.core.deps import SessionDep, StaffUser
from api.app.core.errors import ApiError
from api.app.downloads import record_download
from api.app.routes.files import NO_STORE_HEADERS, file_response
from api.app.schemas.downloads import BudgetFileListOut, BudgetFileOut

router = APIRouter(tags=["files"])


@router.get("/budget-files")
async def list_budget_files(
    current: StaffUser, session: SessionDep, response: Response
) -> BudgetFileListOut:
    """The budget files this person may take; an empty list for other departments.

    이 사람이 받을 수 있는 예산·회계 파일. 다른 부서에게는 빈 목록이다.
    """
    response.headers["Cache-Control"] = NO_STORE_HEADERS["Cache-Control"]
    if not await may_see_budget(session, current):
        return BudgetFileListOut(files=[])
    files = await run_in_threadpool(budget_files)
    return BudgetFileListOut(
        files=[
            BudgetFileOut(
                id=f.id,
                name=f.path.name,
                category=f.category,
                semester=f.semester,
                size=f.path.stat().st_size,
            )
            for f in files
        ]
    )


@router.get("/budget-files/{file_id}/download")
async def download_budget_file(
    file_id: Annotated[str, Path(min_length=1, max_length=128)],
    current: StaffUser,
    session: SessionDep,
) -> Response:
    """Send one budget file and record who took it.

    예산·회계 파일 하나를 보내고 누가 받았는지 기록한다.
    Another department gets the same 404 as an unknown id.
    다른 부서는 없는 id와 똑같은 404를 받는다.
    """
    allowed = await may_see_budget(session, current)
    found = await run_in_threadpool(budget_file, file_id) if allowed else None
    if found is None:
        raise ApiError(404, "file_not_found", "파일을 찾을 수 없습니다.")
    name = found.path.name
    await record_download(session, current.id, "document", found.id, name)
    return file_response(found.path, name)
