"""`dajung info init`: first version from the fee file, then retire it (ADR-035).

`dajung info init`: 회비 파일로 첫 판을 만들고 그 파일을 은퇴시킨다 (ADR-035).
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from typer.testing import CliRunner

import api.app.cli as cli_module
import api.app.documents as documents_module
from api.app.cli import app
from api.app.core.config import settings
from api.app.db.base import Base
from api.app.db.models import InfoVersion, User
from api.app.info import indexing
from api.app.ingest.pipeline import IngestReport

runner = CliRunner()

_FEE_TEXT = """---
doc_type: operation_rule
semester: 2026-2
---

# 다정 회비(동비): 2026-12 기준

## 현재 회비

학기당 30,000원이다.
"""


@pytest.fixture
def env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[tuple[async_sessionmaker[AsyncSession], Path]]:
    data = tmp_path / "data"
    fee = data / "knowledge" / "rules" / "회비.md"
    fee.parent.mkdir(parents=True)
    fee.write_text(_FEE_TEXT, encoding="utf-8")
    # Like live: the manifest key is relative to the working directory, while
    # init is given an absolute path.
    # 라이브처럼: 매니페스트 키는 작업 폴더 기준 상대 경로, init에는 절대 경로를 준다.
    monkeypatch.chdir(tmp_path)
    manifest = data / ".ingest_manifest.json"
    manifest.write_text(json.dumps({"data/knowledge/rules/회비.md": "abc123"}), encoding="utf-8")
    monkeypatch.setattr(settings, "data_dir", data)
    monkeypatch.setattr(settings, "manifest_path", manifest)
    monkeypatch.setattr(indexing, "run_ingest_file", lambda path, dry_run=False: IngestReport())
    monkeypatch.setattr(documents_module, "delete_doc", lambda doc_id: None)
    monkeypatch.setattr(documents_module, "refresh_after_change", lambda: "skipped")

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'info.db'}")

    async def setup() -> async_sessionmaker[AsyncSession]:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        async with factory() as session:
            session.add(
                User(
                    email="owner@example.com",
                    password_hash="unused",  # pragma: allowlist secret
                    name="운영자",
                    role="owner",
                    status="active",
                    profile={},
                )
            )
            await session.commit()
        return factory

    factory = asyncio.run(setup())
    monkeypatch.setattr(cli_module, "_session_factory", lambda: factory)
    yield factory, fee
    asyncio.run(engine.dispose())


def _versions(factory: async_sessionmaker[AsyncSession]) -> list[InfoVersion]:
    async def read() -> list[InfoVersion]:
        async with factory() as session:
            return list((await session.execute(select(InfoVersion))).scalars())

    return asyncio.run(read())


def test_init_makes_version_one_and_retires_the_fee_file(
    env: tuple[async_sessionmaker[AsyncSession], Path],
) -> None:
    factory, fee = env
    result = runner.invoke(app, ["info", "init", "--from", str(fee)])
    assert result.exit_code == 0, result.output
    [version] = _versions(factory)
    assert (version.seq, version.index_status) == (1, "done")
    assert [s["title"] for s in version.sections] == ["회비", "쓰는 플랫폼", "집행부 결정"]
    assert version.sections[0]["body"] == "### 현재 회비\n\n학기당 30,000원이다."
    info = (settings.data_dir / "knowledge" / "현재_정보.md").read_text(encoding="utf-8")
    assert "## 회비" in info and "### 현재 회비" in info
    assert not fee.exists()
    assert [p.name.endswith("회비.md") for p in (settings.data_dir / ".trash").iterdir()] == [True]
    assert json.loads(settings.manifest_path.read_text(encoding="utf-8")) == {}


def test_init_runs_only_once(env: tuple[async_sessionmaker[AsyncSession], Path]) -> None:
    factory, fee = env
    assert runner.invoke(app, ["info", "init", "--from", str(fee)]).exit_code == 0
    fee.write_text(_FEE_TEXT, encoding="utf-8")
    again = runner.invoke(app, ["info", "init", "--from", str(fee)])
    assert again.exit_code == 1
    assert len(_versions(factory)) == 1


def test_a_failed_index_keeps_the_fee_file(
    env: tuple[async_sessionmaker[AsyncSession], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    _, fee = env

    def broken(path: Path, dry_run: bool = False) -> IngestReport:
        raise RuntimeError("local model down")

    monkeypatch.setattr(indexing, "run_ingest_file", broken)
    result = runner.invoke(app, ["info", "init", "--from", str(fee)])
    assert result.exit_code == 1
    assert fee.exists()
