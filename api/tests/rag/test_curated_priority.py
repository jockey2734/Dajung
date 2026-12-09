"""Curated notes outrank raw files (curated-priority spec, 2026-12-09).

정리 자료가 원자료보다 앞선다 (정리 자료 우선 설계, 2026-12-09).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from typer.testing import CliRunner

from api.app import cli
from api.app.core.config import settings
from api.app.ingest.chunker import Chunk
from api.app.ingest.metadata import build_payload, doc_id_for, is_curated
from api.app.rag import qdrant_store, reranker
from api.app.rag.answer import build_context, source_kind


@pytest.fixture(autouse=True)
def _tmp_data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    monkeypatch.setattr(settings, "manifest_path", tmp_path / "data" / ".ingest_manifest.json")
    monkeypatch.setattr(settings, "rerank_top_k", 2)
    monkeypatch.setattr(settings, "rerank_confident", 0.5)


def _item(name: str, score: float, *, curated: bool = False, semester: str = "") -> dict[str, Any]:
    payload = {"source_file": name, "curated": curated, "semester": semester}
    return {"payload": payload, "rerank_score": score}


def _names(items: list[dict[str, Any]]) -> list[str]:
    return [item["payload"]["source_file"] for item in items]


# --- payload flag ---


def test_files_under_data_knowledge_are_curated() -> None:
    knowledge = settings.data_dir / "knowledge"
    assert is_curated(knowledge / "tea" / "녹차.md")
    assert is_curated(knowledge / "현재_정보.md")
    assert not is_curated(settings.data_dir / "인수인계" / "총무.docx")
    assert not is_curated(settings.data_dir / "knowledge_old" / "a.md")


def test_payload_carries_the_curated_flag() -> None:
    chunk = Chunk(text="본문", chunk_index=0, total_chunks=1, locator="sec:0")
    curated = build_payload(settings.data_dir / "knowledge" / "rules" / "a.md", None, chunk, "h")
    raw = build_payload(settings.data_dir / "a.pdf", None, chunk, "h")
    assert curated["curated"] is True
    assert raw["curated"] is False


# --- reserved seat ---


def test_a_confident_curated_note_joins_when_none_was_chosen() -> None:
    ranked = [
        _item("a.pdf", 0.99),
        _item("b.pdf", 0.9),
        _item("c.pdf", 0.8),
        _item("회비.md", 0.6, curated=True),
    ]
    chosen = ranked[:2]
    assert _names(reranker._with_curated_source(ranked, chosen)) == ["a.pdf", "b.pdf", "회비.md"]


def test_no_seat_when_a_curated_note_is_already_chosen() -> None:
    ranked = [
        _item("회비.md", 0.99, curated=True),
        _item("b.pdf", 0.9),
        _item("규칙.md", 0.8, curated=True),
    ]
    chosen = ranked[:2]
    assert reranker._with_curated_source(ranked, chosen) == chosen


def test_a_curated_note_below_the_confident_line_stays_out() -> None:
    # No score bonus: a note that barely fits is not pushed in.
    # 점수 보너스 없음: 겨우 맞는 노트는 밀어 넣지 않는다.
    ranked = [_item("a.pdf", 0.99), _item("b.pdf", 0.9), _item("회비.md", 0.3, curated=True)]
    chosen = ranked[:2]
    assert reranker._with_curated_source(ranked, chosen) == chosen


def test_rerank_adds_the_newest_and_then_the_curated_seat(monkeypatch: pytest.MonkeyPatch) -> None:
    extras: list[tuple[str, dict[str, Any]]] = [
        ("2021 OT.pdf", {"semester": "2021-1"}),
        ("2022 OT.pdf", {"semester": "2022-1"}),
        ("2025 OT.pdf", {"semester": "2025-1"}),
        ("회비.md", {"curated": True}),
    ]
    candidates = [
        {"payload": {"source_file": n, "context_header": n, "text": n, **extra}, "score": 1.0}
        for n, extra in extras
    ]
    monkeypatch.setattr(reranker, "_scores", lambda query, documents: [0.99, 0.98, 0.7, 0.6])
    picked = reranker.rerank("회비 얼마?", candidates)
    assert _names(picked) == ["2021 OT.pdf", "2022 OT.pdf", "2025 OT.pdf", "회비.md"]


# --- labels ---


def test_sources_are_labelled_for_the_answer_model() -> None:
    def entry(name: str, curated: bool) -> dict[str, Any]:
        payload = {"source_file": name, "curated": curated, "context_header": name, "text": "본문"}
        return {"payload": payload}

    context = build_context(
        [entry("현재_정보.md", True), entry("녹차.md", True), entry("2021 OT.pdf", False)]
    )
    assert "[1] 현재_정보.md  (현재 정보, 학기: 미상" in context
    assert "[2] 녹차.md  (정리 자료, 학기: 미상" in context
    assert "[3] 2021 OT.pdf  (학기: 미상" in context


def test_chunks_indexed_before_the_flag_count_as_raw() -> None:
    assert source_kind({"source_file": "녹차.md"}) is None


# --- one-off backfill ---


def test_curated_mark_flags_only_manifest_files_under_knowledge(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    knowledge = str(settings.data_dir / "knowledge" / "tea" / "녹차.md")
    raw = str(settings.data_dir / "인수인계" / "총무.docx")
    settings.manifest_path.parent.mkdir(parents=True)
    settings.manifest_path.write_text(json.dumps({knowledge: "h1", raw: "h2"}), encoding="utf-8")
    marked: list[list[str]] = []
    monkeypatch.setattr(qdrant_store, "mark_curated", marked.append)
    result = CliRunner().invoke(cli.app, ["curated-mark"])
    assert result.exit_code == 0, result.output
    assert marked == [[doc_id_for(knowledge)]]
    assert "1개" in result.output
