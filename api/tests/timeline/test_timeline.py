"""Club history timeline: file loading and GET /timeline (2026-12-12).

동아리 연혁 타임라인: 파일 읽기와 GET /timeline (2026-12-12).
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core import config
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User
from api.app.timeline import load
from api.app.timeline.load import TimelineError, load_timeline
from api.tests.conftest import ApiHarness

EXAMPLE = Path(load.__file__).with_name("example.yaml")


@pytest.fixture(autouse=True)
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(config.settings, "data_dir", tmp_path)
    monkeypatch.setattr(load, "_cache", {})
    return tmp_path


def _write(data_dir: Path, text: str) -> Path:
    path = data_dir / "timeline.yaml"
    path.write_text(text, encoding="utf-8")
    return path


async def _headers(factory: async_sessionmaker[AsyncSession], role: str) -> dict[str, str]:
    user = User(
        email=f"{role}@example.com",
        password_hash=hash_password("pw12345678"),
        name=f"{role} 이름",
        role=role,
        status="active",
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


def test_example_file_fits_the_format(data_dir: Path) -> None:
    shutil.copy(EXAMPLE, data_dir / "timeline.yaml")
    timeline = load_timeline()
    assert timeline is not None
    assert timeline.founded == 2015
    assert [term.end for term in timeline.presidents] == ["2016-2", None]
    assert timeline.events[1].date == "2016-05"


def test_unquoted_dates_and_years_are_accepted(data_dir: Path) -> None:
    _write(
        data_dir,
        "founded: 2015\nevents:\n"
        "  - {date: 2020-10-28, title: 승격}\n"
        "  - {date: 2015, title: 창립, kind: milestone}\n",
    )
    timeline = load_timeline()
    assert timeline is not None
    assert [(e.date, e.year, e.kind) for e in timeline.events] == [
        ("2020-10-28", 2020, "activity"),
        ("2015", 2015, "milestone"),
    ]


def test_missing_file_means_no_timeline() -> None:
    assert load_timeline() is None


@pytest.mark.parametrize(
    "text",
    [
        "founded: 2015\npresidents:\n  - {name: A, from: 2019-3}\n",
        "founded: 2015\npresidents:\n  - {name: A, from: 2019-2, to: 2019-1}\n",
        "founded: 2015\nevents:\n  - {date: 2020-13, title: x}\n",
        "founded: 2015\nevents:\n  - {date: '2020', title: x, kind: party}\n",
        "founded: 2015\nevents:\n  - {date: '2020', title: ''}\n",
        "founded: 2015\nnotes: 모르는 칸\n",
        "founded: [2015\n",
    ],
)
def test_bad_files_raise(data_dir: Path, text: str) -> None:
    _write(data_dir, text)
    with pytest.raises(TimelineError):
        load_timeline()


def test_edits_show_without_restart(data_dir: Path) -> None:
    path = _write(data_dir, "founded: 2015\n")
    first = load_timeline()
    assert first is not None and first.events == []
    assert load_timeline() is first

    path.write_text("founded: 2015\nevents:\n  - {date: '2016', title: 새 사건}\n", "utf-8")
    stat = path.stat()
    os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000))
    second = load_timeline()
    assert second is not None and [e.title for e in second.events] == ["새 사건"]


async def test_staff_read_the_timeline_sorted(api_harness: ApiHarness, data_dir: Path) -> None:
    client, factory, _ = api_harness
    _write(
        data_dir,
        "founded: 2015\n"
        "presidents:\n"
        "  - {name: 회장 B, from: 2017-1}\n"
        "  - {name: 회장 A, from: 2015-1, to: 2016-2}\n"
        "events:\n"
        "  - {date: 2020-10-28, title: 승격, kind: milestone}\n"
        "  - {date: '2015', title: 창립}\n",
    )
    response = await client.get("/timeline", headers=await _headers(factory, "staff"))

    assert response.status_code == 200
    body = response.json()
    assert body["founded"] == 2015
    assert body["presidents"] == [
        {"name": "회장 A", "start": "2015-1", "end": "2016-2"},
        {"name": "회장 B", "start": "2017-1", "end": None},
    ]
    assert [(e["date"], e["year"], e["kind"]) for e in body["events"]] == [
        ("2015", 2015, "activity"),
        ("2020-10-28", 2020, "milestone"),
    ]
    assert body["events"][0]["description"] == ""


async def test_no_file_gives_an_empty_timeline(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    response = await client.get("/timeline", headers=await _headers(factory, "staff"))
    assert response.json() == {"founded": None, "presidents": [], "events": []}


async def test_broken_file_is_503(api_harness: ApiHarness, data_dir: Path) -> None:
    client, factory, _ = api_harness
    _write(data_dir, "founded: nope\n")
    response = await client.get("/timeline", headers=await _headers(factory, "owner"))
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "timeline_unavailable"


async def test_members_cannot_read_the_timeline(api_harness: ApiHarness, data_dir: Path) -> None:
    # Past presidents and events are staff-only (운하 2026-12-12, ADR-034 amendment).
    # 역대 회장·사건은 집행부만 본다 (운하 2026-12-12, ADR-034 개정).
    client, factory, _ = api_harness
    _write(data_dir, "founded: 2015\npresidents:\n  - {name: 회장 A, from: 2015-1}\n")
    response = await client.get("/timeline", headers=await _headers(factory, "member"))
    assert response.status_code == 403
    assert "회장 A" not in response.text


async def test_timeline_needs_login(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness
    response = await client.get("/timeline")
    assert response.status_code == 401
