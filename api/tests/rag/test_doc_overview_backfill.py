"""One-off overview backfill for documents indexed before the field existed (운하 2027-01-01).

요약 칸이 생기기 전에 색인된 문서를 채우는 일회성 보충 (운하 2027-01-01).
The store functions run against an in-memory Qdrant, so the filters are really applied.
Synthetic text only.
저장소 함수는 메모리 Qdrant에서 돌려 필터가 실제로 적용된다. 합성 텍스트만 사용.
"""

from __future__ import annotations

from typing import Any

import pytest
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, PointStruct, VectorParams
from typer.testing import CliRunner

from api.app import cli
from api.app.core.config import settings
from api.app.ingest import context_header, header_backend
from api.app.ingest.header_backend import HeaderBackendUnavailableError
from api.app.rag import qdrant_store
from api.app.rag.qdrant_store import OverviewTarget

_LINE = "[문서: 합성]\n[맥락: {}]"


def _chunk(doc_id: str, index: int, **extra: Any) -> dict[str, Any]:
    return {
        "doc_id": doc_id,
        "source_file": f"{doc_id}.md",
        "category": "운영/회칙",
        "semester": "2099-1",
        "chunk_index": index,
        "context_header": _LINE.format(f"{index}번째 부분."),
        "text": "합성 본문",
        **extra,
    }


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> QdrantClient:
    client = QdrantClient(":memory:")
    client.create_collection(
        settings.collection, vectors_config=VectorParams(size=2, distance=Distance.COSINE)
    )
    monkeypatch.setattr(qdrant_store, "get_client", lambda: client)
    return client


def _put(client: QdrantClient, payloads: list[dict[str, Any]]) -> None:
    client.upsert(
        settings.collection,
        [
            PointStruct(id=number, vector=[0.1, 0.2], payload=payload)
            for number, payload in enumerate(payloads, 1)
        ],
    )


def _overviews(client: QdrantClient) -> dict[tuple[str, int], object]:
    points, _ = client.scroll(settings.collection, limit=100, with_payload=True)
    return {
        (str(p.payload["doc_id"]), int(p.payload["chunk_index"])): p.payload.get("doc_overview")
        for p in points
        if p.payload is not None
    }


def test_missing_overview_lists_blank_documents_with_headers_in_chunk_order(
    store: QdrantClient,
) -> None:
    _put(
        store,
        [
            _chunk("b", 1),
            _chunk("b", 0, doc_overview=""),
            _chunk("a", 0, semester=None, category=None),
            _chunk("done", 0, doc_overview="이미 있는 요약."),
            _chunk("done", 1),
        ],
    )
    targets, total = qdrant_store.docs_missing_overview()
    assert total == 3
    assert targets == [
        OverviewTarget("a", "a.md", "", None, [_LINE.format("0번째 부분.")]),
        OverviewTarget(
            "b",
            "b.md",
            "운영/회칙",
            "2099-1",
            [_LINE.format("0번째 부분."), _LINE.format("1번째 부분.")],
        ),
    ]


def test_set_overview_fills_blank_chunks_of_that_document_only(store: QdrantClient) -> None:
    _put(
        store,
        [
            _chunk("a", 0),
            _chunk("a", 1, doc_overview=""),
            _chunk("b", 0),
            # Re-indexed after the scan: it already carries a fresh overview.
            # 훑은 뒤에 다시 색인됐다: 이미 새 요약이 있다.
            _chunk("fresh", 0, doc_overview="새 요약."),
        ],
    )
    qdrant_store.set_doc_overview("a", "합성 요약.")
    qdrant_store.set_doc_overview("fresh", "옛 헤더로 쓴 요약.")
    assert _overviews(store) == {
        ("a", 0): "합성 요약.",
        ("a", 1): "합성 요약.",
        ("b", 0): None,
        ("fresh", 0): "새 요약.",
    }


# --- the command ---


class _Run:
    """Stand-ins for the store and the model; records what the command wrote.

    저장소와 모델 대역. 명령이 무엇을 썼는지 기록한다.
    """

    def __init__(self, monkeypatch: pytest.MonkeyPatch, targets: list[OverviewTarget]) -> None:
        self.written: list[tuple[str, str]] = []
        self.asked: list[str] = []
        self.fail: set[str] = set()
        monkeypatch.setattr(settings, "header_backend", "local")
        monkeypatch.setattr(qdrant_store, "docs_missing_overview", lambda: (targets, 9))
        monkeypatch.setattr(qdrant_store, "set_doc_overview", self._write)
        monkeypatch.setattr(header_backend, "check_header_backend", lambda: None)
        monkeypatch.setattr(context_header, "overview_for_document", self._overview)

    def _write(self, doc_id: str, overview: str) -> None:
        self.written.append((doc_id, overview))

    def _overview(
        self, source_file: str, category: str, semester: str | None, headers: list[str]
    ) -> str:
        self.asked.append(source_file)
        return "" if source_file in self.fail else f"{source_file} 요약."


def _target(name: str, line: bool = True) -> OverviewTarget:
    header = _LINE.format("합성 부분.") if line else "[문서: 합성]"
    return OverviewTarget(name, f"{name}.md", "운영/회칙", "2099-1", [header])


def test_dry_run_counts_and_writes_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    run = _Run(monkeypatch, [_target("a"), _target("b")])
    result = CliRunner().invoke(cli.app, ["overview-fill", "--dry-run"])
    assert result.exit_code == 0, result.output
    assert "요약이 없는 문서: 2개 (전체 9개)" in result.output
    assert run.asked == [] and run.written == []


def test_fill_writes_each_document_and_skips_those_without_lines(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run = _Run(monkeypatch, [_target("a"), _target("bare", line=False), _target("b")])
    result = CliRunner().invoke(cli.app, ["overview-fill"])
    assert result.exit_code == 0, result.output
    assert run.asked == ["a.md", "b.md"]
    assert run.written == [("a", "a.md 요약."), ("b", "b.md 요약.")]
    assert "요약을 채운 문서: 2개 · 맥락 줄이 없는 문서: 1개 · 실패: 0개" in result.output


def test_fill_stops_after_failures_in_a_row_and_exits_nonzero(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run = _Run(monkeypatch, [_target(name) for name in ("a", "b", "c", "d", "e")])
    run.fail = {"b.md", "c.md", "d.md"}
    monkeypatch.setattr(settings, "header_abort_after_failures", 3)
    result = CliRunner().invoke(cli.app, ["overview-fill"])
    assert result.exit_code == 1
    assert run.asked == ["a.md", "b.md", "c.md", "d.md"]
    assert run.written == [("a", "a.md 요약.")]
    assert "연속 3번 실패" in result.output


def test_fill_does_not_start_without_a_header_model(monkeypatch: pytest.MonkeyPatch) -> None:
    run = _Run(monkeypatch, [_target("a")])

    def unavailable() -> None:
        raise HeaderBackendUnavailableError("local model is not ready")

    monkeypatch.setattr(header_backend, "check_header_backend", unavailable)
    result = CliRunner().invoke(cli.app, ["overview-fill"])
    assert result.exit_code == 1
    assert "local model is not ready" in result.output
    monkeypatch.setattr(settings, "header_backend", "off")
    assert CliRunner().invoke(cli.app, ["overview-fill"]).exit_code == 1
    assert run.asked == [] and run.written == []
