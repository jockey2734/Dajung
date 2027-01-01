"""Pipeline dry-run behavior — fully offline (Dajung.md §9).

파이프라인 dry-run 동작 — 완전 오프라인 (Dajung.md §9).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path

import pytest

from api.app.core import config
from api.app.ingest import pipeline
from api.app.ingest.chunker import Chunk
from api.app.ingest.context_header import HeaderResult
from api.app.ingest.header_backend import HeaderBackendUnavailableError, HeaderGenerationError
from api.app.ingest.metadata import doc_id_for
from api.app.ingest.parsers import ParsedDoc, parse_file
from api.app.ingest.pipeline import InventoryMissingError, run_ingest, run_ingest_file


@pytest.fixture(autouse=True)
def _isolate_paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Point manifest/CSV at the temp dir so real project files are untouched.
    # 매니페스트·CSV를 임시 경로로 돌려 실제 프로젝트 파일을 건드리지 않는다.
    monkeypatch.setenv("DAJUNG_MANIFEST_PATH", str(tmp_path / "manifest.json"))
    monkeypatch.setenv("DAJUNG_CSV_PATH", str(tmp_path / "no_such.csv"))
    from api.app.core import config

    monkeypatch.setattr(config, "settings", config.Settings(_env_file=None))  # type: ignore[call-arg]
    # Modules imported `settings` by value — patch their references too.
    # 모듈들이 settings를 값으로 임포트했으므로 참조도 함께 패치한다.
    from api.app.ingest import chunker, lock, metadata, pipeline

    monkeypatch.setattr(pipeline, "settings", config.settings)
    monkeypatch.setattr(chunker, "settings", config.settings)
    # The shared ingest lock sits beside the manifest; without this it lands in ./data.
    # 공용 인제스트 잠금은 매니페스트 옆에 생긴다. 이게 없으면 ./data에 생긴다.
    monkeypatch.setattr(lock, "settings", config.settings)
    monkeypatch.setattr(metadata, "settings", config.settings)


def test_dry_run_counts_and_no_manifest(tmp_docs: Path, tmp_path: Path) -> None:
    report = run_ingest(tmp_docs, dry_run=True)
    assert report.scanned == 2  # guide.md + note.txt
    assert report.upserted_chunks == 0
    assert report.errors == []
    assert not (tmp_path / "manifest.json").exists()


def test_dry_run_excludes(tmp_docs: Path) -> None:
    (tmp_docs / "~$lock.docx").write_bytes(b"x")
    (tmp_docs / "로고.png").write_bytes(b"x")
    incident = tmp_docs / "사건사고"
    incident.mkdir()
    (incident / "사건.txt").write_text("비밀", encoding="utf-8")

    report = run_ingest(tmp_docs, dry_run=True)
    assert report.excluded["tempfile"] == 1
    assert report.excluded["image"] == 1
    assert report.excluded["incident"] == 1
    assert report.scanned == 2


def test_ingesting_the_whole_folder_skips_the_archive(
    tmp_docs: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Live mounts the archive inside data/; a memo in it is for one semester's 집행부.
    # 라이브는 아카이브를 data/ 안에 붙인다. 그 안의 메모는 그 학기 집행부만 본다.
    monkeypatch.setattr(config.settings, "archive_dir", tmp_docs / "archive")
    meeting = tmp_docs / "archive" / "minutes" / "2026-2" / "abc"
    meeting.mkdir(parents=True)
    (meeting / "memo.md").write_text("회의 메모", encoding="utf-8")

    report = run_ingest(tmp_docs, dry_run=True)
    assert report.excluded["archive"] == 1
    assert report.scanned == 2
    assert run_ingest_file(meeting / "memo.md", dry_run=True).scanned == 0


def test_parse_error_recorded_not_raised(tmp_docs: Path) -> None:
    (tmp_docs / "미지원.hwp").write_bytes(b"x")
    report = run_ingest(tmp_docs, dry_run=True)
    assert len(report.errors) == 1
    assert report.errors[0][0] == "미지원.hwp"
    assert "UnsupportedFormatError" in report.errors[0][1]
    # Other files still processed.
    # 다른 파일은 계속 처리된다.
    assert report.scanned == 3


def test_summary_format(tmp_docs: Path) -> None:
    report = run_ingest(tmp_docs, dry_run=True)
    text = report.summary()
    assert "scanned: 2" in text and "errors: 0" in text


def test_single_file_dry_run_only_scans_target(tmp_docs: Path) -> None:
    report = run_ingest_file(tmp_docs / "guide.md", dry_run=True)
    assert report.scanned == 1
    assert report.errors == []


def test_csv_lookup_uses_path_under_data_dir_not_filename(
    tmp_docs: Path, tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Two files named note.txt; the CSV marks only the one under 기록/ as a photo-category
    # row. A filename-keyed lookup would exclude both.
    # note.txt가 두 개이고 CSV는 기록/ 아래 것만 사진 분류로 표시한다. 파일명 키
    # 조회였다면 둘 다 제외됐다.
    from api.app.core import config

    (tmp_docs / "기록").mkdir()
    (tmp_docs / "기록" / "note.txt").write_text("사진 설명\n", encoding="utf-8")
    csv_path = tmp_path_factory.mktemp("csv") / "list.csv"
    csv_path.write_text(
        "번호,파일명,폴더,상대경로,확장자,카테고리,학기,크기(KB),수정일시,비고\n"
        "1,note.txt,기록,기록\\note.txt,.txt,기록/활동사진,2019-1,1,,\n",
        encoding="utf-8-sig",
    )
    # The autouse fixture points pipeline.settings at this same config.settings object.
    # autouse 픽스처가 pipeline.settings를 바로 이 config.settings 객체로 돌려놨다.
    monkeypatch.setattr(config.settings, "csv_path", csv_path)
    monkeypatch.setattr(config.settings, "data_dir", tmp_docs)

    report = run_ingest(tmp_docs, dry_run=True)

    assert report.excluded["image"] == 1
    assert report.scanned == 2  # guide.md + top-level note.txt


def test_csv_rules_keep_rosters_and_flagged_files_out(
    tmp_docs: Path, tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A whole-tree ingest must not index what the inventory marks "do not ingest" (S31-2).
    # 트리 전체 ingest도 목록이 ingest 제외로 표시한 것은 색인하지 않는다 (S31 정정 2).
    from api.app.core import config

    (tmp_docs / "회원").mkdir()
    (tmp_docs / "회원" / "명부.txt").write_text("합성 명부\n", encoding="utf-8")
    (tmp_docs / "운영").mkdir()
    (tmp_docs / "운영" / "회의.txt").write_text("합성 회의록\n", encoding="utf-8")
    (tmp_docs / "운영" / "정리본.txt").write_text("합성 정리본\n", encoding="utf-8")
    csv_path = tmp_path_factory.mktemp("csv") / "list.csv"
    csv_path.write_text(
        "번호,파일명,폴더,상대경로,확장자,카테고리,학기,크기(KB),수정일시,비고\n"
        "1,명부.txt,회원,회원\\명부.txt,.txt,회원/명단-명부,2019,1,,PII-정제필요\n"
        "2,회의.txt,운영,운영\\회의.txt,.txt,운영/회의록,2019,1,,PII-정제필요\n"
        "3,정리본.txt,운영,운영\\정리본.txt,.txt,운영/회의록,2019-2,1,,hwp변환본\n",
        encoding="utf-8-sig",
    )
    monkeypatch.setattr(config.settings, "csv_path", csv_path)
    monkeypatch.setattr(config.settings, "data_dir", tmp_docs)

    report = run_ingest(tmp_docs, dry_run=True)

    assert report.excluded["csv_category"] == 1  # the 회원 category wins over its PII tag
    assert report.excluded["csv_note"] == 1
    assert report.scanned == 3  # guide.md + note.txt + 운영/정리본.txt


_INVENTORY_HEADER = "번호,파일명,폴더,상대경로,확장자,카테고리,학기,크기(KB),수정일시,비고\n"


@pytest.mark.parametrize("content", [None, _INVENTORY_HEADER])
def test_ingest_under_data_dir_refuses_without_inventory(
    tmp_docs: Path, monkeypatch: pytest.MonkeyPatch, content: str | None
) -> None:
    # Missing or empty inventory under data/ = every CSV rule silently off → fail closed.
    # data/ 아래에서 목록이 없거나 비면 CSV 규칙이 조용히 꺼진다 → 중단한다.
    from api.app.core import config

    inventory = tmp_docs / "list.csv"
    if content is not None:
        inventory.write_text(content, encoding="utf-8-sig")
    monkeypatch.setattr(config.settings, "csv_path", inventory)
    monkeypatch.setattr(config.settings, "data_dir", tmp_docs)

    with pytest.raises(InventoryMissingError):
        run_ingest(tmp_docs, dry_run=True)
    with pytest.raises(InventoryMissingError):
        run_ingest_file(tmp_docs / "guide.md", dry_run=True)


def test_inventory_inside_data_dir_is_never_ingested(
    tmp_docs: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The inventory is a parseable .csv listing every file name — skip it, count it.
    # 목록은 모든 파일명을 담은 파싱 가능한 .csv다 — 건너뛰고 집계한다.
    from api.app.core import config

    inventory = tmp_docs / "다정_파일목록.csv"
    inventory.write_text(
        _INVENTORY_HEADER + "1,note.txt,(최상위),note.txt,.txt,운영/회의록,2019,1,,\n",
        encoding="utf-8-sig",
    )
    monkeypatch.setattr(config.settings, "csv_path", inventory)
    monkeypatch.setattr(config.settings, "data_dir", tmp_docs)

    report = run_ingest(tmp_docs, dry_run=True)

    assert report.excluded["inventory"] == 1
    assert report.scanned == 2  # guide.md + note.txt


def test_files_in_hidden_folders_are_never_ingested(
    tmp_docs: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Rule 8 used to check only the file name, so data/.bakeoff/copy.md was indexed.
    # 규칙 8은 파일 이름만 봐서 data/.bakeoff/copy.md가 색인되던 문제.
    from api.app.core import config

    inventory = tmp_docs / "다정_파일목록.csv"
    inventory.write_text(
        _INVENTORY_HEADER + "1,note.txt,(최상위),note.txt,.txt,운영/회의록,2019,1,,\n",
        encoding="utf-8-sig",
    )
    (tmp_docs / ".bakeoff").mkdir()
    (tmp_docs / ".bakeoff" / "copy.md").write_text("# 사본\n\n비교용 사본.\n", encoding="utf-8")
    monkeypatch.setattr(config.settings, "csv_path", inventory)
    monkeypatch.setattr(config.settings, "data_dir", tmp_docs)

    report = run_ingest(tmp_docs, dry_run=True)

    assert report.excluded["hidden"] == 1
    assert report.scanned == 2  # guide.md + note.txt


# --- header backend rules (ADR-031): offline Qdrant, embedder and header model ---


class _FakeVector:
    def __init__(self) -> None:
        self.dense = [0.0]
        self.sparse: dict[int, float] = {}


class _FakeEmbedder:
    def encode(self, texts: list[str]) -> list[_FakeVector]:
        return [_FakeVector() for _ in texts]


def _ok_header(chunk: Chunk, **_: object) -> HeaderResult:
    return HeaderResult("[문서: 합성]", failed=False)


def _failed_header(chunk: Chunk, **_: object) -> HeaderResult:
    return HeaderResult("[문서: 합성]", failed=True)


def _unavailable() -> None:
    raise HeaderBackendUnavailableError("model qwen3.5:9b is not pulled")


def _describe(fail_on: set[str], calls: list[str]) -> Callable[[str], str]:
    """Fake summarize_document: fails for texts containing a marker, records every call.

    가짜 summarize_document: 표식이 든 본문이면 실패하고, 모든 호출을 기록한다.
    """

    def fake(text: str) -> str:
        calls.append(text)
        if any(marker in text for marker in fail_on):
            raise HeaderGenerationError("local header call failed: ReadTimeout")
        return "합성 문서 설명."

    return fake


def _write(docs: Path, *names: str) -> None:
    for name in names:
        (docs / name).write_text(f"# {name}\n\n합성 본문 {name}.\n", encoding="utf-8")


@pytest.fixture
def live(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A docs folder and offline stand-ins so the non-dry-run path runs in-process.

    문서 폴더와 오프라인 대역 — dry-run이 아닌 경로를 프로세스 안에서 돌린다.
    """
    from api.app.rag import qdrant_store

    monkeypatch.setattr(pipeline, "check_header_backend", lambda: None)
    monkeypatch.setattr(pipeline, "_get_embedder", lambda: _FakeEmbedder())
    monkeypatch.setattr(pipeline, "header_for_chunk", _ok_header)
    monkeypatch.setattr(qdrant_store, "ensure_collection", lambda: None)
    monkeypatch.setattr(qdrant_store, "delete_doc", lambda doc_id: None)
    monkeypatch.setattr(
        qdrant_store, "upsert_chunks", lambda payloads, dense, sparse: len(payloads)
    )
    docs = tmp_path / "docs"
    docs.mkdir()
    return docs


def test_unavailable_backend_stops_before_any_file(
    live: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _write(live, "a.md")
    calls: list[str] = []
    monkeypatch.setattr(pipeline, "check_header_backend", _unavailable)
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), calls))
    with pytest.raises(HeaderBackendUnavailableError):
        run_ingest(live)
    assert calls == []
    assert not (tmp_path / "manifest.json").exists()


def test_dry_run_skips_backend_check(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _write(live, "a.md")
    monkeypatch.setattr(pipeline, "check_header_backend", _unavailable)
    assert run_ingest(live, dry_run=True).scanned == 1


def test_failed_description_fails_file_and_next_run_retries(
    live: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _write(live, "a.md", "b.md")
    calls: list[str] = []
    monkeypatch.setattr(pipeline, "summarize_document", _describe({"a.md"}, calls))
    report = run_ingest(live)
    assert [name for name, _ in report.errors] == ["a.md"]
    assert report.errors[0][1].startswith("HeaderGenerationError:")
    manifest = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    assert [Path(key).name for key in manifest] == ["b.md"]

    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), calls))
    retry = run_ingest(live)
    assert retry.errors == []
    assert retry.skipped_manifest == 1
    assert retry.upserted_chunks > 0


def test_failures_in_a_row_stop_the_run(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config.settings, "header_abort_after_failures", 2)
    _write(live, "a.md", "b.md", "c.md")
    calls: list[str] = []
    monkeypatch.setattr(pipeline, "summarize_document", _describe({"a.md", "b.md", "c.md"}, calls))
    report = run_ingest(live)
    assert len(calls) == 2
    assert report.aborted == "2 files in a row failed on header backend local"
    assert "aborted: 2 files in a row" in report.summary()


def test_described_file_resets_the_failure_streak(
    live: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config.settings, "header_abort_after_failures", 2)
    _write(live, "a.md", "b.md", "c.md", "d.md")
    calls: list[str] = []
    monkeypatch.setattr(pipeline, "summarize_document", _describe({"a.md", "c.md", "d.md"}, calls))
    report = run_ingest(live)
    # a fails (1), b resets (0), c fails (1), d fails (2) → stop after d.
    # Without the reset the run would stop at c and never describe d.
    # a 실패(1), b 성공으로 0, c 실패(1), d 실패(2) → d 뒤에 멈춘다.
    # 0으로 되돌리지 않으면 c에서 멈춰 d는 설명하지 않는다.
    assert len(calls) == 4
    assert report.aborted


def test_chunk_header_failures_are_counted(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _write(live, "a.md")
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    monkeypatch.setattr(pipeline, "header_for_chunk", _failed_header)
    report = run_ingest(live)
    assert report.errors == []
    assert report.upserted_chunks > 0
    assert report.header_failures == report.upserted_chunks
    assert f"header failures: {report.header_failures}" in report.summary()


def test_file_without_chunks_is_not_described(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Frontmatter-only markdown parses to an empty body and zero chunks.
    # frontmatter만 있는 마크다운은 본문이 비어 청크가 0개다.
    (live / "only_meta.md").write_text("---\ndoc_type: misc\n---\n", encoding="utf-8")
    calls: list[str] = []
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), calls))
    report = run_ingest(live)
    assert calls == []
    assert report.errors == []


def test_dry_run_never_asks_for_ocr(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _write(live, "a.md")
    seen: list[bool] = []

    def spy(path: Path, ocr: bool = False) -> ParsedDoc:
        seen.append(ocr)
        return parse_file(path, ocr=ocr)

    monkeypatch.setattr(pipeline, "parse_file", spy)
    run_ingest(live, dry_run=True)
    assert seen == [False]


def test_real_run_asks_for_ocr_and_marks_ocr_documents(
    live: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _write(live, "a.md")
    seen: list[bool] = []
    header_ocr: list[object] = []

    def spy(path: Path, ocr: bool = False) -> ParsedDoc:
        seen.append(ocr)
        parsed = parse_file(path, ocr=ocr)
        parsed.kind = "pdf_ocr"
        return parsed

    def header(chunk: Chunk, **kwargs: object) -> HeaderResult:
        header_ocr.append(kwargs.get("ocr"))
        return HeaderResult("[문서: 합성 | OCR]", failed=False)

    monkeypatch.setattr(pipeline, "parse_file", spy)
    monkeypatch.setattr(pipeline, "header_for_chunk", header)
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    report = run_ingest(live)
    assert seen == [True]
    assert header_ocr and all(flag is True for flag in header_ocr)
    assert report.ocr_files == 1
    assert "ocr files: 1" in report.summary()


def test_real_run_refreshes_the_graph(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from api.app.kg import build

    _write(live, "a.md")
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    monkeypatch.setattr(build, "refresh_after_change", lambda: "rebuilt (5 nodes, 1 edges)")
    report = run_ingest(live)
    assert report.graph == "rebuilt (5 nodes, 1 edges)"
    assert "graph: rebuilt (5 nodes, 1 edges)" in report.summary()


def test_dry_run_leaves_the_graph_alone(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from api.app.kg import build

    def never() -> str:
        raise AssertionError("dry run must not touch the graph")

    _write(live, "a.md")
    monkeypatch.setattr(build, "refresh_after_change", never)
    assert run_ingest(live, dry_run=True).graph == ""


def test_graph_list_folder_is_never_ingested(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    graph_dir = live / "graph"
    graph_dir.mkdir()
    (graph_dir / "seeds.yaml").write_text("roles: [가상부]\n", encoding="utf-8")
    monkeypatch.setattr(config.settings, "kg_seeds_path", graph_dir / "seeds.yaml")
    report = run_ingest(live, dry_run=True)
    assert report.excluded["graph_lists"] == 1
    assert report.errors == []


def _flag_as_pii(docs: Path, csv_dir: Path, monkeypatch: pytest.MonkeyPatch, tag: str) -> None:
    csv_path = csv_dir / "list.csv"
    csv_path.write_text(
        _INVENTORY_HEADER
        + f"1,a.md,,a.md,.md,운영/회의록,2019,1,,{tag}\n"
        + "2,b.md,,b.md,.md,운영/회의록,2019,1,,\n",
        encoding="utf-8-sig",
    )
    monkeypatch.setattr(config.settings, "csv_path", csv_path)
    monkeypatch.setattr(config.settings, "data_dir", docs)


def _record_deletes(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    from api.app.rag import qdrant_store

    deleted: list[str] = []
    monkeypatch.setattr(qdrant_store, "delete_doc", deleted.append)
    return deleted


def test_a_file_flagged_after_indexing_loses_its_chunks(
    live: Path,
    tmp_path: Path,
    tmp_path_factory: pytest.TempPathFactory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 2026-12-13: another club's sample form was tagged PII-정제필요 after it was indexed;
    # its chunks stayed searchable until removed by hand.
    # 2026-12-13: 다른 동아리 견본 서류를 색인 뒤에 PII-정제필요로 표시했지만 손으로
    # 지울 때까지 청크가 검색에 남았다.
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    _write(live, "a.md", "b.md")
    csv_dir = tmp_path_factory.mktemp("csv")
    _flag_as_pii(live, csv_dir, monkeypatch, tag="")
    run_ingest(live)
    deleted = _record_deletes(monkeypatch)

    _flag_as_pii(live, csv_dir, monkeypatch, tag="PII-정제필요")
    report = run_ingest(live)

    assert deleted == [doc_id_for(str(live / "a.md"))]
    manifest = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    assert [Path(key).name for key in manifest] == ["b.md"]
    assert report.pruned == ["a.md"]
    assert "pruned (now excluded): 1" in report.summary()
    assert run_ingest(live).pruned == []


def test_a_dry_run_never_prunes(
    live: Path,
    tmp_path: Path,
    tmp_path_factory: pytest.TempPathFactory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    _write(live, "a.md", "b.md")
    csv_dir = tmp_path_factory.mktemp("csv")
    _flag_as_pii(live, csv_dir, monkeypatch, tag="")
    run_ingest(live)
    deleted = _record_deletes(monkeypatch)

    _flag_as_pii(live, csv_dir, monkeypatch, tag="PII-정제필요")
    report = run_ingest(live, dry_run=True)

    assert deleted == []
    assert report.pruned == []
    manifest = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    assert sorted(Path(key).name for key in manifest) == ["a.md", "b.md"]


def test_a_file_excluded_from_the_start_is_not_deleted(
    live: Path, tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    _write(live, "a.md", "b.md")
    _flag_as_pii(live, tmp_path_factory.mktemp("csv"), monkeypatch, tag="PII-정제필요")
    deleted = _record_deletes(monkeypatch)

    report = run_ingest(live)

    # b.md is re-indexed (delete then upsert); a.md was never indexed, so nothing to prune.
    # b.md는 다시 색인(지우고 넣기)되고, a.md는 색인된 적이 없어 지울 것이 없다.
    assert deleted == [doc_id_for(str(live / "b.md"))]
    assert report.pruned == []


# --- PII masking (2026-12-15): numbers never reach chunks, the header model or Qdrant ---


def _capture(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, object]]:
    from api.app.rag import qdrant_store

    stored: list[dict[str, object]] = []

    def upsert(payloads: list[dict[str, object]], dense: object, sparse: object) -> int:
        stored.extend(payloads)
        return len(payloads)

    monkeypatch.setattr(qdrant_store, "upsert_chunks", upsert)
    return stored


def test_numbers_are_masked_before_chunks_and_header_model(
    live: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    stored = _capture(monkeypatch)
    calls: list[str] = []
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), calls))
    (live / "form.md").write_text(
        "# 신청서\n\n대표 2099000001, 010-1234-5678, 토스뱅크 1000-1234-5678\n",
        encoding="utf-8",
    )
    run_ingest(live)
    texts = [str(p["text"]) for p in stored] + calls
    assert texts
    for text in texts:
        assert "2099000001" not in text
        assert "5678" not in text
    assert "[학번]" in str(stored[0]["text"])
    # One person's numbers do not make a roster.
    # 한 사람의 번호로는 명단이 되지 않는다.
    assert stored[0]["restricted"] is False


def test_many_student_ids_make_a_president_only_roster(
    live: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    stored = _capture(monkeypatch)
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    rows = "\n".join(f"| 부원{i} | 20990000{i:02d} |" for i in range(5))
    (live / "활동 내역.md").write_text(f"# 활동 내역\n\n{rows}\n", encoding="utf-8")
    run_ingest(live)
    assert stored
    assert all(p["restricted"] is True for p in stored)
    assert all(p["allowed_roles"] == ["president"] for p in stored)


def test_reindex_files_ignores_the_manifest(live: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from api.app.ingest.pipeline import reindex_files

    _capture(monkeypatch)
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    _write(live, "a.md", "b.md")
    run_ingest(live)
    assert run_ingest(live).skipped_manifest == 2
    report = reindex_files([live / "a.md"])
    assert report.skipped_manifest == 0
    assert report.upserted_chunks >= 1
    assert run_ingest(live).skipped_manifest == 2


# --- document overview (운하 2027-01-01): on every chunk, written from headers, not embedded ---


def test_overview_is_stored_on_every_chunk_and_stays_out_of_the_embedded_text(
    live: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    stored = _capture(monkeypatch)
    embedded: list[str] = []
    seen: list[tuple[str, list[str]]] = []

    class _RecordingEmbedder(_FakeEmbedder):
        def encode(self, texts: list[str]) -> list[_FakeVector]:
            embedded.extend(texts)
            return super().encode(texts)

    def header(chunk: Chunk, **_: object) -> HeaderResult:
        return HeaderResult(f"[문서: 합성]\n[맥락: {chunk.chunk_index}번째 부분.]", failed=False)

    def overview(source_file: str, category: str, semester: str | None, headers: list[str]) -> str:
        seen.append((source_file, headers))
        return "합성 문서 요약."

    monkeypatch.setattr(pipeline, "_get_embedder", lambda: _RecordingEmbedder())
    monkeypatch.setattr(pipeline, "header_for_chunk", header)
    monkeypatch.setattr(pipeline, "overview_for_document", overview)
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    monkeypatch.setattr(config.settings, "chunk_max_chars", 40)
    monkeypatch.setattr(config.settings, "chunk_min_chars", 1)
    monkeypatch.setattr(config.settings, "chunk_overlap_chars", 0)
    body = "\n\n".join(f"## 절 {n}\n\n합성 본문 {n} 문단입니다. 내용은 없습니다." for n in range(4))
    (live / "long.md").write_text(body + "\n", encoding="utf-8")

    run_ingest(live)

    assert len(stored) >= 2
    assert {payload["doc_overview"] for payload in stored} == {"합성 문서 요약."}
    # One call per document, with every chunk header in order.
    # 문서당 한 번, 모든 청크 헤더를 순서대로 넘긴다.
    assert seen == [("long.md", [str(payload["context_header"]) for payload in stored])]
    assert embedded and all("합성 문서 요약." not in text for text in embedded)


def test_overview_failure_still_indexes_the_file(
    live: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    stored = _capture(monkeypatch)
    monkeypatch.setattr(pipeline, "summarize_document", _describe(set(), []))
    monkeypatch.setattr(pipeline, "overview_for_document", lambda *_: "")
    _write(live, "a.md")
    report = run_ingest(live)
    assert report.errors == []
    assert report.upserted_chunks == len(stored) >= 1
    assert stored[0]["doc_overview"] == ""
