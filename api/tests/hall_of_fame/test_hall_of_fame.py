"""명예의 전당: file loading and GET /hall-of-fame (2026-12-12).

명예의 전당: 파일 읽기와 GET /hall-of-fame (2026-12-12).
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core import config
from api.app.core.security import create_access_token, hash_password
from api.app.core.yaml_file import YamlFileError
from api.app.db.models import User
from api.app.hall_of_fame import load
from api.app.hall_of_fame.load import load_hall_of_fame
from api.tests.conftest import ApiHarness

EXAMPLE = Path(load.__file__).with_name("example.yaml")
# Block style, so a test can append more keys to the same entry.
# 블록 형식 — 테스트가 같은 항목에 키를 덧붙일 수 있다.
MINIMAL = (
    "inductees:\n"
    "  - name: 부원 A\n"
    "    cohort: 10\n"
    "    category: tea\n"
    "    title: 찻잎 사전\n"
    "    summary: 한 줄\n"
)


@pytest.fixture(autouse=True)
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(config.settings, "data_dir", tmp_path)
    monkeypatch.setattr(load._file, "_cache", {})
    return tmp_path


def _write(data_dir: Path, text: str) -> Path:
    path = data_dir / "hall_of_fame.yaml"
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
    shutil.copy(EXAMPLE, data_dir / "hall_of_fame.yaml")
    hall = load_hall_of_fame()
    assert hall is not None
    first, second = hall.inductees
    assert (first.monogram, first.featured, first.achievements[0].value) == ("차", True, "12회")
    assert first.tributes[0].by == "24-2 집행부"
    assert (second.monogram, second.story, second.links) == (None, "", [])
    assert (first.badge, second.badge) == ("founder", None)


def test_numbers_in_achievements_read_as_written(data_dir: Path) -> None:
    _write(data_dir, MINIMAL + "    achievements: [{label: 시음회, value: 12}]\n")
    hall = load_hall_of_fame()
    assert hall is not None and hall.inductees[0].achievements[0].value == "12"


def test_minimal_entry_and_allowed_links(data_dir: Path) -> None:
    # The base entry is valid on its own, so the failures below come from their extras.
    # 기본 항목은 그대로 유효하다 — 아래 실패는 덧붙인 부분 때문이다.
    _write(
        data_dir,
        MINIMAL
        + "    links:\n"
        + "      - {label: 연혁, href: /history}\n"
        + "      - {label: 홈, href: /}\n"
        + "      - {label: 글, href: 'https://example.com/a'}\n",
    )
    hall = load_hall_of_fame()
    assert hall is not None and len(hall.inductees[0].links) == 3


def test_missing_file_means_nobody_yet() -> None:
    assert load_hall_of_fame() is None


@pytest.mark.parametrize(
    "extra",
    [
        "    links: [{label: x, href: 'javascript:alert(1)'}]\n",
        "    links: [{label: x, href: 'http://example.com'}]\n",
        "    links: [{label: x, href: '//evil.example'}]\n",
        "    monogram: 차정\n",
        "    tributes: [{quote: a}, {quote: b}, {quote: c}, {quote: d}]\n",
        "    featured: maybe\n",
        "    photo: me.jpg\n",
        "    badge: president\n",
    ],
)
def test_bad_entries_raise(data_dir: Path, extra: str) -> None:
    _write(data_dir, MINIMAL + extra)
    with pytest.raises(YamlFileError):
        load_hall_of_fame()


@pytest.mark.parametrize(
    "text",
    [
        "inductees:\n  - {name: A, cohort: 0, category: tea, title: t, summary: s}\n",
        "inductees:\n  - {name: A, cohort: 6기, category: tea, title: t, summary: s}\n",
        "inductees:\n  - {name: A, joined: 2024-1, category: tea, title: t, summary: s}\n",
        "inductees:\n  - {name: A, cohort: 6, category: tech, title: t, summary: s}\n",
        "inductees:\n  - {name: A, cohort: 6, category: tea, title: t, summary: '"
        + "가" * 81
        + "'}\n",
        "inductees: [\n",
    ],
)
def test_bad_files_raise(data_dir: Path, text: str) -> None:
    _write(data_dir, text)
    with pytest.raises(YamlFileError):
        load_hall_of_fame()


def test_edits_show_without_restart(data_dir: Path) -> None:
    path = _write(data_dir, "inductees: []\n")
    assert load_hall_of_fame() is not None
    path.write_text(MINIMAL, "utf-8")
    stat = path.stat()
    os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000))
    hall = load_hall_of_fame()
    assert hall is not None and [i.name for i in hall.inductees] == ["부원 A"]


async def test_members_see_inductees_in_file_order(api_harness: ApiHarness, data_dir: Path) -> None:
    client, factory, _ = api_harness
    shutil.copy(EXAMPLE, data_dir / "hall_of_fame.yaml")
    response = await client.get("/hall-of-fame", headers=await _headers(factory, "member"))

    assert response.status_code == 200
    first, second = response.json()["inductees"]
    assert [first["name"], second["name"]] == ["부원 A", "부원 B"]
    # The card letter falls back to the name's first character.
    # 카드 글자는 이름 첫 글자로 채워진다.
    assert (first["monogram"], second["monogram"]) == ("차", "부")
    assert first["links"] == [{"label": "2024년 연혁 보기", "href": "/history"}]
    assert second["achievements"] == [] and second["tributes"] == []


async def test_no_file_gives_an_empty_hall(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    response = await client.get("/hall-of-fame", headers=await _headers(factory, "staff"))
    assert response.json() == {"inductees": []}


async def test_broken_file_is_503(api_harness: ApiHarness, data_dir: Path) -> None:
    client, factory, _ = api_harness
    _write(data_dir, "inductees: nope\n")
    response = await client.get("/hall-of-fame", headers=await _headers(factory, "owner"))
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "hall_of_fame_unavailable"


async def test_hall_of_fame_needs_login(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness
    assert (await client.get("/hall-of-fame")).status_code == 401
