"""Meeting minutes API over synthetic data (ADR-048).

회의록 API 테스트 (합성 데이터, ADR-048).
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.created_files import MARKER_NAME
from api.app.db.models import MeetingMinutes, StaffSemester, User
from api.app.routes import minutes as minutes_routes
from api.tests.conftest import ApiHarness

# 2027-01-09 14:00 KST: January belongs to the semester before, 2026-2.
# 2027-01-09 14:00 KST: 1월은 앞 학기인 2026-2에 든다.
START = datetime(2027, 1, 9, 5, 0, tzinfo=UTC)
MEETING = {"meeting_date": "2027-01-09"}

Factory = async_sessionmaker[AsyncSession]
Headers = dict[str, str]


@pytest.fixture(autouse=True)
def clock(monkeypatch: pytest.MonkeyPatch) -> dict[str, datetime]:
    now = {"at": START}
    monkeypatch.setattr(minutes_routes, "minutes_now", lambda: now["at"])
    return now


@pytest.fixture(autouse=True)
def switched_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "minutes_enabled", True)


@pytest.fixture(autouse=True)
def archive(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    (tmp_path / MARKER_NAME).write_text("", encoding="utf-8")
    monkeypatch.setattr(settings, "archive_dir", tmp_path)
    return tmp_path


async def _account(
    factory: Factory, name: str, role: str = "staff", roster: tuple[str, ...] = ()
) -> Headers:
    """An account, linked on the roster of each given semester.

    계정 하나. 받은 학기마다 명단에 연결한다.
    """
    user = User(
        email=f"{name}@example.com",
        password_hash=hash_password("minutes-password"),  # pragma: allowlist secret
        name=name,
        role=role,
        status="active",
        expires_at=datetime.now(UTC) + timedelta(days=30) if role == "staff" else None,
        profile={},
    )
    async with factory() as session:
        session.add(user)
        # The id is set when the row is written; the roster rows need it.
        # id는 행을 쓸 때 정해진다. 명단 행이 그 id를 쓴다.
        await session.flush()
        for semester in roster:
            session.add(
                StaffSemester(
                    semester=semester, department="기획부", member_name=name, user_id=user.id
                )
            )
        await session.commit()
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


def _folder(archive: Path, minutes_id: str) -> Path:
    return archive / "minutes" / "2026-2" / minutes_id.replace("-", "")


def _line(text: str, **extra: Any) -> dict[str, Any]:
    return {"text": text, **extra}


async def test_members_and_staff_off_the_roster_cannot_start_minutes(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    member = await _account(factory, "member-one", role="member")
    unlisted = await _account(factory, "staff-unlisted")

    refused = await client.get("/minutes", headers=member)
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "forbidden_role"

    assert (await client.get("/minutes", headers=unlisted)).json() == []
    started = await client.post("/minutes", headers=unlisted, json=MEETING)
    assert started.status_code == 403
    assert started.json()["error"]["code"] == "minutes_roster_required"


async def test_create_writes_the_folder_and_keeps_names_out_of_the_database(
    api_harness: ApiHarness, archive: Path
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))

    created = await client.post(
        "/minutes",
        headers=writer,
        json={
            **MEETING,
            "agenda": ["신입 모집 일정", " 찻장 재고 "],
            "attendees": [
                {"name": "합성 회장", "department": "회장단", "position": "회장"},
                {"name": "합성 손님"},
            ],
        },
    )
    assert created.status_code == 201
    data = created.json()
    assert data["semester"] == "2026-2"
    assert data["title"] == "2027-01-09 정기 회의"
    assert data["status"] == "draft"
    assert data["agenda"] == ["신입 모집 일정", "찻장 재고"]
    assert data["version"] == 1
    assert data["saved_by_name"] == "staff-writer"
    assert data["can_see_source"] is True
    assert data["memo"] == ""

    folder = _folder(archive, data["id"])
    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    assert [person["name"] for person in meta["attendees"]] == ["합성 회장", "합성 손님"]
    assert (folder / "minutes.json").is_file()
    assert "합성 회장, 합성 손님 (2명)" in (folder / "minutes.md").read_text(encoding="utf-8")

    listed = (await client.get("/minutes", headers=writer)).json()
    assert [item["attendee_count"] for item in listed] == [2]
    async with factory() as session:
        row = (await session.execute(select(MeetingMinutes))).scalar_one()
    stored = [str(getattr(row, column.name)) for column in MeetingMinutes.__table__.columns]
    assert not any("합성" in value for value in stored)


async def test_update_saves_the_body_and_counts_the_todos(
    api_harness: ApiHarness, archive: Path
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    minutes_id = (await client.post("/minutes", headers=writer, json=MEETING)).json()["id"]

    body = {
        "content": [_line("모집은 2월 22일부터 받는다.", evidence="03:12", by_ai=True)],
        "todos": [
            _line("모집 글 초안 올리기", department="홍보부", due="2027-02-15"),
            _line("다회 차 정하기", department="기획부", done=True),
        ],
        "etc": [_line("다음 회의는 1월 23일.")],
    }
    updated = await client.patch(
        f"/minutes/{minutes_id}", headers=writer, json={"kind": "urgent", "body": body}
    )
    assert updated.status_code == 200
    data = updated.json()
    assert data["kind"] == "urgent"
    assert data["body"]["content"][0] == {
        "text": "모집은 2월 22일부터 받는다.",
        "evidence": "03:12",
        "by_ai": True,
    }
    assert [todo["done"] for todo in data["body"]["todos"]] == [False, True]

    listed = (await client.get("/minutes", headers=writer)).json()[0]
    assert (listed["kind"], listed["todo_total"], listed["todo_done"]) == ("urgent", 2, 1)
    document = (_folder(archive, minutes_id) / "minutes.md").read_text(encoding="utf-8")
    assert "- [ ] 모집 글 초안 올리기 · 홍보부 · 2027-02-15" in document
    assert "- [x] 다회 차 정하기 · 기획부" in document

    empty = await client.patch(
        f"/minutes/{minutes_id}", headers=writer, json={"body": {"content": [_line("")]}}
    )
    assert empty.status_code == 422


async def test_the_source_is_for_that_semesters_roster_only(
    api_harness: ApiHarness, archive: Path
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    colleague = await _account(factory, "staff-colleague", roster=("2026-2", "2027-1"))
    successor = await _account(factory, "staff-successor", roster=("2027-1",))
    president = await _account(factory, "president-one", role="president")
    minutes_id = (await client.post("/minutes", headers=writer, json=MEETING)).json()["id"]
    body = {"content": [_line("대관은 운영지원부가 신청한다.")]}
    await client.patch(f"/minutes/{minutes_id}", headers=writer, json={"body": body})

    saved = await client.patch(
        f"/minutes/{minutes_id}/source", headers=writer, json={"memo": "회의 중 메모"}
    )
    assert saved.status_code == 200
    assert saved.json()["memo"] == "회의 중 메모"
    seen = (await client.get(f"/minutes/{minutes_id}", headers=colleague)).json()
    assert (seen["can_see_source"], seen["memo"]) == (True, "회의 중 메모")

    # Next semester's staff and a president off the roster read the minutes, not the source.
    # 다음 학기 집행부와 명단에 없는 회장은 회의록은 보고 원문은 못 본다.
    for outsider in (successor, president):
        hidden = await client.get(f"/minutes/{minutes_id}", headers=outsider)
        assert hidden.status_code == 200
        assert (hidden.json()["can_see_source"], hidden.json()["memo"]) == (False, None)
        assert hidden.json()["body"]["content"][0]["text"] == "대관은 운영지원부가 신청한다."
        refused = await client.patch(
            f"/minutes/{minutes_id}/source", headers=outsider, json={"memo": "덮어쓰기"}
        )
        assert refused.status_code == 403
        assert refused.json()["error"]["code"] == "minutes_source_forbidden"
    memo = (_folder(archive, minutes_id) / "memo.md").read_text(encoding="utf-8")
    assert memo == "회의 중 메모"


async def test_the_owner_writes_without_being_on_the_roster(api_harness: ApiHarness) -> None:
    # 운하 2027-01-02.
    client, factory, _ = api_harness
    owner = await _account(factory, "owner-one", role="owner")
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    assert (await client.get("/minutes/roster", headers=owner)).json()["can_write"] is True

    made = await client.post("/minutes", headers=owner, json=MEETING)
    assert made.status_code == 201
    url = f"/minutes/{made.json()['id']}"
    saved = await client.patch(f"{url}/source", headers=owner, json={"memo": "운영자 메모"})
    assert saved.json()["memo"] == "운영자 메모"
    # And the source of minutes someone else started.
    # 다른 사람이 시작한 회의록의 원문도 본다.
    theirs = (await client.post("/minutes", headers=writer, json=MEETING)).json()["id"]
    await client.patch(f"/minutes/{theirs}/source", headers=writer, json={"memo": "집행부 메모"})
    assert (await client.get(f"/minutes/{theirs}", headers=owner)).json()["memo"] == "집행부 메모"


async def test_the_date_cannot_leave_the_semester(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2", "2027-1"))
    minutes_id = (await client.post("/minutes", headers=writer, json=MEETING)).json()["id"]

    moved = await client.patch(
        f"/minutes/{minutes_id}", headers=writer, json={"meeting_date": "2027-03-05"}
    )
    assert moved.status_code == 400
    assert moved.json()["error"]["code"] == "validation"

    inside = await client.patch(
        f"/minutes/{minutes_id}", headers=writer, json={"meeting_date": "2027-02-20"}
    )
    assert inside.status_code == 200
    assert (inside.json()["meeting_date"], inside.json()["semester"]) == ("2027-02-20", "2026-2")

    absurd = await client.post("/minutes", headers=writer, json={"meeting_date": "0999-01-09"})
    assert absurd.status_code == 422


async def test_history_keeps_one_version_per_person_and_pause(
    api_harness: ApiHarness, clock: dict[str, datetime]
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    colleague = await _account(factory, "staff-colleague", roster=("2026-2",))
    minutes_id = (await client.post("/minutes", headers=writer, json=MEETING)).json()["id"]
    url = f"/minutes/{minutes_id}"

    async def save(headers: Headers, text: str, minutes_later: int) -> dict[str, Any]:
        clock["at"] = START + timedelta(minutes=minutes_later)
        response = await client.patch(
            url, headers=headers, json={"body": {"content": [_line(text)]}}
        )
        assert response.status_code == 200
        saved: dict[str, Any] = response.json()
        return saved

    # The same person a minute later: still the first version.
    # 같은 사람이 1분 뒤에: 여전히 첫 판.
    assert (await save(writer, "첫 줄", 1))["version"] == 1
    # Someone else: the first version goes to the history.
    # 다른 사람: 첫 판이 수정 기록으로 간다.
    second = await save(colleague, "둘째 줄", 2)
    assert (second["version"], second["saved_by_name"]) == (2, "staff-colleague")
    # Nothing changed: no new version and the save time stays.
    # 바뀐 것이 없으면 새 판도 없고 저장 시각도 그대로다.
    same = await save(colleague, "둘째 줄", 30)
    assert (same["version"], same["saved_at"]) == (2, second["saved_at"])
    # The same person after a long pause: a new version.
    # 같은 사람이 한참 뒤에: 새 판.
    assert (await save(colleague, "셋째 줄", 40))["version"] == 3

    listed = (await client.get(f"{url}/versions", headers=writer)).json()
    assert [(item["version"], item["saved_by_name"], item["current"]) for item in listed] == [
        (3, "staff-colleague", True),
        (2, "staff-colleague", False),
        (1, "staff-writer", False),
    ]
    first = (await client.get(f"{url}/versions/1", headers=writer)).json()
    assert first["body"]["content"][0]["text"] == "첫 줄"
    current = (await client.get(f"{url}/versions/3", headers=writer)).json()
    assert current["body"]["content"][0]["text"] == "셋째 줄"
    missing = await client.get(f"{url}/versions/9", headers=writer)
    assert missing.status_code == 404


async def test_without_the_archive_marker_nothing_is_made(
    api_harness: ApiHarness, archive: Path
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    (archive / MARKER_NAME).unlink()

    refused = await client.post("/minutes", headers=writer, json=MEETING)
    assert refused.status_code == 503
    assert refused.json()["error"]["code"] == "archive_unavailable"
    assert (await client.get("/minutes", headers=writer)).json() == []
    assert not (archive / "minutes").exists()


async def test_roster_comes_in_club_order_without_account_details(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    unlisted = await _account(factory, "staff-unlisted")
    async with factory() as session:
        for semester, department, name, position in (
            ("2026-2", "총무부", "합성 총무", "부장"),
            ("2026-2", "회장단", "합성 부회장", "부회장"),
            ("2026-2", "회장단", "합성 회장", "회장"),
            ("2025-2", "회장단", "옛 회장", "회장"),
        ):
            session.add(
                StaffSemester(
                    semester=semester, department=department, member_name=name, position=position
                )
            )
        await session.commit()

    roster = (await client.get("/minutes/roster", headers=writer)).json()
    assert (roster["semester"], roster["can_write"]) == ("2026-2", True)
    assert [member["name"] for member in roster["members"]] == [
        "합성 회장",
        "합성 부회장",
        "staff-writer",
        "합성 총무",
    ]
    assert all(set(member) == {"name", "department", "position"} for member in roster["members"])

    other = (await client.get("/minutes/roster", headers=unlisted)).json()
    assert other["can_write"] is False
    earlier = (await client.get("/minutes/roster?semester=2025-2", headers=writer)).json()
    assert [member["name"] for member in earlier["members"]] == ["옛 회장"]
    assert earlier["can_write"] is False


async def test_delete_is_for_admins_and_the_folder_stays(
    api_harness: ApiHarness, archive: Path
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    owner = await _account(factory, "owner-one", role="owner")
    minutes_id = (await client.post("/minutes", headers=writer, json=MEETING)).json()["id"]

    refused = await client.delete(f"/minutes/{minutes_id}", headers=writer)
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "admin_required"

    assert (await client.delete(f"/minutes/{minutes_id}", headers=owner)).status_code == 204
    assert (await client.get(f"/minutes/{minutes_id}", headers=writer)).status_code == 404
    meta = json.loads((_folder(archive, minutes_id) / "meta.json").read_text(encoding="utf-8"))
    assert meta["deleted_by"]
    assert meta["deleted_at"] == START.isoformat()


async def test_status_tells_the_web_whether_to_show_the_page(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    staff = await _account(factory, "staff-status")
    member = await _account(factory, "member-status", role="member")

    assert (await client.get("/minutes/status", headers=staff)).json() == {"enabled": True}
    assert (await client.get("/minutes/status", headers=member)).json() == {"enabled": False}
    assert (await client.get("/minutes/status")).status_code == 401

    monkeypatch.setattr(settings, "minutes_enabled", False)
    assert (await client.get("/minutes/status", headers=staff)).json() == {"enabled": False}


async def test_the_switch_off_hides_every_route(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, archive: Path
) -> None:
    client, factory, _ = api_harness
    listed = await _account(factory, "staff-switch", roster=("2026-2",))
    made = (await client.post("/minutes", headers=listed, json=MEETING)).json()["id"]

    monkeypatch.setattr(settings, "minutes_enabled", False)
    calls = [
        ("GET", "/minutes", None),
        ("POST", "/minutes", MEETING),
        ("GET", "/minutes/roster", None),
        ("GET", f"/minutes/{made}", None),
        ("PATCH", f"/minutes/{made}", {"title": "바뀐 제목"}),
        ("PATCH", f"/minutes/{made}/source", {"memo": "메모"}),
        ("GET", f"/minutes/{made}/versions", None),
        ("GET", f"/minutes/{made}/versions/1", None),
        ("DELETE", f"/minutes/{made}", None),
    ]
    for method, url, payload in calls:
        refused = await client.request(method, url, headers=listed, json=payload)
        assert refused.status_code == 404, (method, url)
        assert refused.json()["error"]["code"] == "minutes_disabled"

    # Nothing was changed or removed while it was off.
    # 꺼져 있는 동안 바뀌거나 지워진 것이 없다.
    monkeypatch.setattr(settings, "minutes_enabled", True)
    kept = (await client.get(f"/minutes/{made}", headers=listed)).json()
    assert kept["title"] == "2027-01-09 정기 회의"
    assert (_folder(archive, made) / "meta.json").exists()


async def test_a_page_left_open_cannot_write_over_a_newer_save(
    api_harness: ApiHarness, clock: dict[str, datetime]
) -> None:
    client, factory, _ = api_harness
    first = await _account(factory, "staff-first", roster=("2026-2",))
    second = await _account(factory, "staff-second", roster=("2026-2",))
    opened = (await client.post("/minutes", headers=first, json=MEETING)).json()
    url = f"/minutes/{opened['id']}"

    clock["at"] = START + timedelta(minutes=1)
    base = {"base_saved_at": opened["saved_at"]}
    newer = await client.patch(url, headers=second, json={"agenda": ["둘째"], **base})
    assert newer.status_code == 200

    stale = await client.patch(url, headers=first, json={"agenda": ["첫째"], **base})
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "minutes_conflict"
    assert (await client.get(url, headers=first)).json()["agenda"] == ["둘째"]

    fresh = {"agenda": ["첫째"], "base_saved_at": newer.json()["saved_at"]}
    assert (await client.patch(url, headers=first, json=fresh)).status_code == 200


async def test_the_memo_refuses_a_stale_save(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    first = await _account(factory, "staff-memo-1", roster=("2026-2",))
    second = await _account(factory, "staff-memo-2", roster=("2026-2",))
    opened = (await client.post("/minutes", headers=first, json=MEETING)).json()
    url = f"/minutes/{opened['id']}/source"
    base = {"base_memo_rev": opened["memo_rev"]}

    assert (await client.patch(url, headers=second, json={"memo": "둘째", **base})).json()[
        "memo"
    ] == "둘째"
    stale = await client.patch(url, headers=first, json={"memo": "첫째", **base})
    assert stale.status_code == 409
    # The same text again is not a conflict: a retry after a lost answer must pass.
    # 같은 글을 다시 보내는 것은 충돌이 아니다. 답을 못 받은 뒤의 재시도는 통과해야 한다.
    again = await client.patch(url, headers=first, json={"memo": "둘째", **base})
    assert again.status_code == 200
