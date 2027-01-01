"""One-off re-index of documents whose indexed text shows broken tables (운하 2027-01-01).

색인된 글에 깨진 표가 보이는 문서만 다시 색인하는 일회성 명령 (운하 2027-01-01).
The finder runs against an in-memory Qdrant; the re-index itself is replaced, so nothing is
parsed or embedded. Synthetic text only.
찾는 함수는 메모리 Qdrant에서 돌리고, 재색인 자체는 바꿔 끼워서 파싱·임베딩이 없다.
합성 텍스트만 사용.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, PointStruct, VectorParams
from typer.testing import CliRunner

from api.app import cli
from api.app.core.config import settings
from api.app.ingest import pipeline
from api.app.ingest.metadata import doc_id_for
from api.app.rag import qdrant_store

_SOUND = "| 항목 | 금액 |\n| --- | --- |\n| 가상 품목 | 1000 |"
# Rows whose header stayed in the chunk before.
# 머리줄이 앞 청크에 남은 줄들.
_CUT = "| 가상 품목 둘 | 2000 |\n| 가상 품목 셋 | 3000 |"
_BROKEN_KEY = "data/합성/가상 표.docx"
_SOUND_KEY = "data/합성/가상 글.docx"


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> QdrantClient:
    client = QdrantClient(":memory:")
    client.create_collection(
        settings.collection, vectors_config=VectorParams(size=2, distance=Distance.COSINE)
    )
    payloads = [
        {"doc_id": doc_id_for(_BROKEN_KEY), "chunk_index": 0, "text": _SOUND},
        {"doc_id": doc_id_for(_BROKEN_KEY), "chunk_index": 1, "text": _CUT},
        {"doc_id": doc_id_for(_SOUND_KEY), "chunk_index": 0, "text": _SOUND},
    ]
    client.upsert(
        settings.collection,
        [
            PointStruct(id=number, vector=[0.1, 0.2], payload=payload)
            for number, payload in enumerate(payloads, 1)
        ],
    )
    monkeypatch.setattr(qdrant_store, "get_client", lambda: client)
    return client


@pytest.fixture
def reindexed(monkeypatch: pytest.MonkeyPatch) -> list[Path]:
    seen: list[Path] = []

    def fake(paths: list[Path]) -> pipeline.IngestReport:
        seen.extend(paths)
        return pipeline.IngestReport()

    monkeypatch.setattr(pipeline, "reindex_files", fake)
    monkeypatch.setattr(
        pipeline, "load_manifest", lambda: {_BROKEN_KEY: "합성", _SOUND_KEY: "합성"}
    )
    return seen


def test_finder_names_only_documents_with_broken_tables(store: QdrantClient) -> None:
    assert qdrant_store.doc_ids_with_broken_tables() == {doc_id_for(_BROKEN_KEY)}


def test_dry_run_counts_and_indexes_nothing(store: QdrantClient, reindexed: list[Path]) -> None:
    result = CliRunner().invoke(cli.app, ["table-reindex", "--dry-run"])
    assert result.exit_code == 0
    assert "표가 깨진 문서: 1개 (매니페스트에 없는 문서 0개)" in result.output
    assert reindexed == []


def test_run_reindexes_only_the_broken_document(store: QdrantClient, reindexed: list[Path]) -> None:
    result = CliRunner().invoke(cli.app, ["table-reindex"])
    assert result.exit_code == 0
    assert reindexed == [Path(_BROKEN_KEY)]


def test_document_missing_from_the_manifest_is_reported_not_indexed(
    store: QdrantClient, reindexed: list[Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "load_manifest", lambda: {_SOUND_KEY: "합성"})
    result = CliRunner().invoke(cli.app, ["table-reindex"])
    assert result.exit_code == 0
    assert "표가 깨진 문서: 1개 (매니페스트에 없는 문서 1개)" in result.output
    assert reindexed == []


def test_store_failure_exits_with_an_error(
    reindexed: list[Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    def down() -> QdrantClient:
        raise ConnectionError("합성 연결 실패")

    monkeypatch.setattr(qdrant_store, "get_client", down)
    result = CliRunner().invoke(cli.app, ["table-reindex"])
    assert result.exit_code == 1
    assert reindexed == []
