from __future__ import annotations

from pathlib import Path

import pytest

from api.app.core.config import settings


@pytest.fixture(autouse=True)
def notes_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A temp data/knowledge with three folders; settings point every path there.

    폴더 세 개가 있는 임시 data/knowledge. settings가 모든 경로를 여기로 가리킨다.
    """
    data = tmp_path / "data"
    monkeypatch.setattr(settings, "data_dir", data)
    monkeypatch.setattr(settings, "manifest_path", data / ".ingest_manifest.json")
    root = data / "knowledge"
    (root / "tea").mkdir(parents=True)
    (root / "rules").mkdir()
    (root / "handover").mkdir()
    (root / "handover" / "인계.md").write_text(
        "---\ndoc_type: handover\nrole: general\nsensitivity: low\n---\n\n# 인계\n열쇠.\n",
        encoding="utf-8",
    )
    (root / "tea" / "녹차.md").write_text(
        "---\ndoc_type: tea_knowledge\nrole: general\nsensitivity: low\n---\n\n# 녹차\n70도.\n",
        encoding="utf-8",
    )
    (root / "rules" / "비밀.md").write_text(
        "---\ndoc_type: operation_rule\nrestricted: true\n---\n\n# 비밀\n",
        encoding="utf-8",
    )
    (root / "현재_정보.md").write_text("# 현재 정보\n", encoding="utf-8")
    return root
