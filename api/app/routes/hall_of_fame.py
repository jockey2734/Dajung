"""명예의 전당 for every signed-in role, members included (2026-12-12).

로그인한 모든 역할(부원 포함)이 보는 명예의 전당 (2026-12-12).

The data is a server file (data/hall_of_fame.yaml) the operator edits after asking
each person; there is no edit endpoint by design (spec 2026-12-12).

데이터는 운영자가 한 사람씩 동의를 받은 뒤 고치는 서버 파일(data/hall_of_fame.yaml)이다.
편집 API는 일부러 없다 (2026-12-12 설계).
"""

from __future__ import annotations

from fastapi import APIRouter

from api.app.core.deps import CurrentUser
from api.app.core.errors import ApiError
from api.app.core.yaml_file import YamlFileError
from api.app.hall_of_fame.load import load_hall_of_fame
from api.app.schemas.hall_of_fame import HallOfFameOut, InducteeOut

router = APIRouter(prefix="/hall-of-fame", tags=["hall-of-fame"])


@router.get("")
async def get_hall_of_fame(current: CurrentUser) -> HallOfFameOut:
    """Inductees in file order; empty until the file exists.

    파일 순서대로의 사람들. 파일이 생기기 전에는 비어 있다.
    """
    try:
        hall = load_hall_of_fame()
    except YamlFileError as exc:
        raise ApiError(
            503, "hall_of_fame_unavailable", "명예의 전당을 불러오지 못했습니다."
        ) from exc
    if hall is None:
        return HallOfFameOut(inductees=[])
    return HallOfFameOut(
        inductees=[
            InducteeOut(
                **inductee.model_dump(exclude={"monogram"}),
                monogram=inductee.monogram or inductee.name[0],
            )
            for inductee in hall.inductees
        ]
    )
