"""Ingest pipeline: scan → parse → chunk → header → embed → upsert (Dajung.md §8.9).

ingest 파이프라인: 스캔 → 파싱 → 청킹 → 헤더 → 임베딩 → 업서트 (Dajung.md §8.9).
Manifest-based idempotency; per-file errors never abort the run, except the header
backend rule (ADR-031): the run does not start when the header model cannot run, and
stops after header_abort_after_failures files in a row fail on it.
매니페스트 기반 멱등성. 파일 단위 오류는 전체 실행을 멈추지 않는다. 예외는 헤더
백엔드 규칙(ADR-031)이다: 헤더 모델을 쓸 수 없으면 시작하지 않고, 연속
header_abort_after_failures개 파일이 실패하면 멈춘다.
"""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.core.pii import is_roster, mask_numbers
from api.app.ingest.chunker import chunk_document
from api.app.ingest.context_header import (
    header_for_chunk,
    overview_for_document,
    summarize_document,
)
from api.app.ingest.exclude import is_excluded
from api.app.ingest.header_backend import HeaderGenerationError, check_header_backend
from api.app.ingest.lock import ingest_lock
from api.app.ingest.metadata import (
    MINUTES_CATEGORY,
    CsvRow,
    build_payload,
    csv_row_for,
    doc_id_for,
    final_minutes_id,
    infer_semester,
    load_csv_index,
    parse_frontmatter,
)
from api.app.ingest.parsers import ParserError, parse_file

if TYPE_CHECKING:
    from api.app.rag.embedder import Embedder

log = get_logger(__name__)


class InventoryMissingError(RuntimeError):
    """Refuse to ingest under data/ without the file inventory (fail closed).

    파일 목록 없이 data/ 아래를 인덱싱하지 않는다 (fail closed).
    Without it every CSV rule — do-not-ingest exclusions, categories, semesters —
    silently stops applying, so rosters and receipts would be indexed.
    목록이 없으면 CSV 규칙(ingest 제외·카테고리·학기)이 조용히 전부 꺼져 명단·영수증이
    색인된다.
    """


def _is_under(path: Path, root: Path) -> bool:
    return path.resolve().is_relative_to(root.resolve())


_EMBEDDER: Embedder | None = None


def _get_embedder() -> Embedder:
    """Load the (heavy) embedder lazily and only once.

    무거운 임베더를 지연·1회만 로드한다.
    """
    from api.app.rag.embedder import Embedder

    global _EMBEDDER
    if _EMBEDDER is None:
        _EMBEDDER = Embedder()
    return _EMBEDDER


@dataclass
class IngestReport:
    scanned: int = 0
    skipped_manifest: int = 0
    excluded: Counter[str] = field(default_factory=Counter)
    upserted_chunks: int = 0
    # Chunks indexed with the metadata-only header because the model part failed.
    # 모델 부분이 실패해 메타데이터 헤더만으로 색인한 청크 수.
    header_failures: int = 0
    # PDFs with no text layer that the local vision model read (ADR-030 revision).
    # 텍스트 층이 없어 로컬 비전 모델이 판독한 PDF 수 (ADR-030 개정).
    ocr_files: int = 0
    errors: list[tuple[str, str]] = field(default_factory=list)
    # Files indexed earlier whose chunks were removed because they are now excluded.
    # 예전에 색인됐지만 지금은 제외 대상이라 청크를 지운 파일.
    pruned: list[str] = field(default_factory=list)
    # Why the run stopped early; "" when it ran to the end.
    # 실행이 일찍 멈춘 이유. 끝까지 돌았으면 "".
    aborted: str = ""
    # Document-graph refresh status after a real run (ADR-031); "" on dry runs.
    # 실제 실행 뒤 문서 그래프 재구성 상태 (ADR-031). dry-run이면 "".
    graph: str = ""

    def summary(self) -> str:
        lines = [
            f"scanned: {self.scanned}",
            f"skipped (manifest): {self.skipped_manifest}",
            f"excluded: {dict(self.excluded)}",
            f"upserted chunks: {self.upserted_chunks}",
            f"header failures: {self.header_failures}",
            f"ocr files: {self.ocr_files}",
            f"errors: {len(self.errors)}",
        ]
        lines.extend(f"  {name}: {err}" for name, err in self.errors)
        if self.pruned:
            lines.append(f"pruned (now excluded): {len(self.pruned)}")
            lines.extend(f"  {name}" for name in self.pruned)
        if self.graph:
            lines.append(f"graph: {self.graph}")
        if self.aborted:
            lines.append(f"aborted: {self.aborted}")
        return "\n".join(lines)


def load_manifest() -> dict[str, str]:
    path = settings.manifest_path
    if path.exists():
        data: dict[str, str] = json.loads(path.read_text(encoding="utf-8"))
        return data
    return {}


def flush_manifest(manifest: dict[str, str]) -> None:
    path = settings.manifest_path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")


def _prune(path: Path, manifest: dict[str, str], report: IngestReport) -> None:
    """Remove an excluded file's chunks if an earlier run indexed it.

    예전 실행이 색인한 파일이 지금 제외 대상이면 그 청크를 지운다.
    Tagging a file in the inventory (e.g. PII) used to stop only its re-indexing; its old
    chunks stayed searchable (2026-12-13: another club's sample form with phone numbers).
    목록에서 파일에 표시(예: PII)를 해도 예전에는 다시 색인만 막고 옛 청크는 검색에
    남았다 (2026-12-13: 전화번호가 든 다른 동아리 견본 서류).
    """
    from api.app.rag.qdrant_store import delete_doc

    delete_doc(doc_id_for(str(path)))
    del manifest[str(path)]
    flush_manifest(manifest)
    report.pruned.append(path.name)
    log.info("pruned excluded file", file=path.name)


def run_ingest(target_dir: Path, rebuild: bool = False, dry_run: bool = False) -> IngestReport:
    """Ingest every eligible file under target_dir.

    target_dir 아래 대상 파일을 전부 인덱싱한다.
    dry_run: parse/chunk stats only — no LLM, no embedding, no upsert,
    and the manifest is left untouched.
    dry_run: 파싱·청킹 통계만 — LLM·임베딩·업서트 없음, 매니페스트도 안 건드림.
    """
    paths = sorted(path for path in target_dir.rglob("*") if path.is_file())
    return _run_ingest_paths(paths, rebuild=rebuild, dry_run=dry_run)


def run_ingest_file(path: Path, dry_run: bool = False) -> IngestReport:
    """Ingest one eligible file through the same pipeline as the CLI.

    CLI와 같은 파이프라인으로 대상 파일 하나만 인덱싱한다.
    """
    return _run_ingest_paths([path], rebuild=False, dry_run=dry_run)


def reindex_files(paths: list[Path]) -> IngestReport:
    """Re-index these files even when unchanged, keeping the rest of the manifest.

    바뀌지 않았어도 이 파일들만 다시 색인한다. 매니페스트의 나머지는 그대로 둔다.
    Used when an ingest rule changes chunk text (e.g. PII masking) for files
    already indexed.
    이미 색인된 파일의 청크 글을 바꾸는 규칙(예: 개인정보 가리기)을 입힐 때 쓴다.
    """
    return _run_ingest_paths(paths, rebuild=False, dry_run=False, force=True)


def forget_files(paths: list[Path]) -> None:
    """Take these files out of search and the manifest; the files themselves stay.

    이 파일들을 검색과 매니페스트에서 뺀다. 파일은 그대로 둔다.
    """
    from api.app.kg.build import refresh_after_change
    from api.app.rag.qdrant_store import delete_doc

    with ingest_lock():
        manifest = load_manifest()
        for path in paths:
            delete_doc(doc_id_for(str(path)))
            manifest.pop(str(path), None)
        flush_manifest(manifest)
    refresh_after_change()


def _run_ingest_paths(
    paths: list[Path], *, rebuild: bool, dry_run: bool, force: bool = False
) -> IngestReport:
    # A dry run never writes the manifest, so it does not wait for the lock.
    # 예행연습은 매니페스트를 안 쓰므로 잠금을 기다리지 않는다.
    if dry_run:
        return _run_ingest_paths_unlocked(paths, rebuild=rebuild, dry_run=True, force=force)
    with ingest_lock():
        return _run_ingest_paths_unlocked(paths, rebuild=rebuild, dry_run=False, force=force)


def _run_ingest_paths_unlocked(
    paths: list[Path], *, rebuild: bool, dry_run: bool, force: bool = False
) -> IngestReport:
    report = IngestReport()
    csv_index = load_csv_index(settings.csv_path)
    if not csv_index and any(_is_under(path, settings.data_dir) for path in paths):
        raise InventoryMissingError(
            f"file inventory missing or empty: {settings.csv_path} — "
            "refusing to ingest under data/ without it"
        )
    inventory = settings.csv_path.resolve()
    # The reviewed graph lists live under data/ but are not documents (ADR-031).
    # 문서 그래프 검토 목록은 data/ 아래에 있지만 문서가 아니다 (ADR-031).
    graph_lists = settings.kg_seeds_path.parent.resolve()
    manifest = {} if rebuild else load_manifest()

    if not dry_run:
        # Refuse to start when the header model cannot run (ADR-031).
        # 헤더 모델을 쓸 수 없으면 시작하지 않는다 (ADR-031).
        check_header_backend()
        from api.app.rag.qdrant_store import ensure_collection

        ensure_collection()

    # Files in a row whose description failed on the header backend (ADR-031).
    # 헤더 백엔드에서 문서 설명이 연속으로 실패한 파일 수 (ADR-031).
    backend_failures = 0
    for path in paths:
        # The inventory sits inside data/ and .csv is a parseable format — it lists
        # every file name, so it must never become a document itself.
        # 목록은 data/ 안에 있고 .csv는 파싱 가능한 형식이다 — 모든 파일명을 담고
        # 있으므로 그 자체가 문서로 색인되면 안 된다.
        if path.resolve() == inventory:
            report.excluded["inventory"] += 1
            continue
        if path.resolve().is_relative_to(graph_lists):
            report.excluded["graph_lists"] += 1
            continue
        csv_row: CsvRow | None = csv_row_for(csv_index, path, settings.data_dir)
        excluded, reason = is_excluded(
            path,
            csv_row.category if csv_row else None,
            csv_row.note if csv_row else None,
            root=settings.data_dir,
            archive=settings.archive_dir,
        )
        if excluded:
            report.excluded[reason] += 1
            if not dry_run and str(path) in manifest:
                _prune(path, manifest, report)
            continue
        report.scanned += 1

        try:
            raw = path.read_bytes()
            doc_hash = hashlib.sha256(raw).hexdigest()[:16]
            if not force and manifest.get(str(path)) == doc_hash:
                report.skipped_manifest += 1
                continue

            # Vision OCR runs on real runs only — dry runs stay off the GPU.
            # 비전 판독은 실제 실행에서만 — dry-run은 GPU를 쓰지 않는다.
            parsed = parse_file(path, ocr=not dry_run)
            ocr = parsed.kind == "pdf_ocr"

            # Curated markdown carries YAML frontmatter overrides.
            # 큐레이션 마크다운은 YAML frontmatter로 메타를 덮어쓴다.
            frontmatter: dict[str, object] = {}
            if path.suffix.lower() == ".md":
                frontmatter, body = parse_frontmatter(parsed.text)
                parsed.text = body

            # Mask 학번, phones and accounts before chunking and the header model.
            # 청킹과 헤더 모델 전에 학번·전화번호·계좌를 가린다.
            parsed.text, pii = mask_numbers(parsed.text)
            if parsed.pages is not None:
                parsed.pages = [mask_numbers(page)[0] for page in parsed.pages]
            roster = is_roster(pii, settings.pii_roster_threshold)

            chunks = chunk_document(parsed, path.suffix)
            for chunk in chunks:
                chunk.total_chunks = len(chunks)

            if dry_run:
                log.info("dry-run", file=path.name, chunks=len(chunks))
                continue

            category = csv_row.category if csv_row else ""
            semester = infer_semester(path.name, csv_row.semester if csv_row else "")
            if final_minutes_id(path) is not None:
                # The file name starts with a date, and "2027-10-…" reads as semester 2027-1.
                # 파일 이름이 날짜로 시작해 "2027-10-…"이 2027-1학기로 읽힌다.
                category, semester = MINUTES_CATEGORY, str(frontmatter["semester"])
            # No chunks, nothing to describe — skip the model call.
            # 청크가 없으면 설명할 것도 없다 — 모델 호출을 건너뛴다.
            doc_summary = ""
            if chunks:
                doc_summary = summarize_document(parsed.text)
                backend_failures = 0

            results = [
                header_for_chunk(
                    chunk,
                    source_file=path.name,
                    category=category,
                    semester=semester,
                    doc_summary=doc_summary,
                    ocr=ocr,
                )
                for chunk in chunks
            ]
            report.header_failures += sum(result.failed for result in results)
            # The overview is written from the finished headers and stored on every chunk.
            # It is shown in the 자료 preview only and stays out of the embedded text.
            # 요약은 다 쓴 헤더를 보고 만들어 모든 청크에 저장한다. 자료 미리 보기에만
            # 보이고 임베딩 글에는 넣지 않는다.
            overview = overview_for_document(
                path.name, category, semester, [result.header for result in results]
            )
            payloads = [
                build_payload(
                    path,
                    csv_row,
                    chunk,
                    doc_hash,
                    context_header=result.header,
                    frontmatter=frontmatter,
                    roster=roster,
                    doc_overview=overview,
                )
                for chunk, result in zip(chunks, results, strict=True)
            ]
            texts = [
                f"{result.header}\n---\n{chunk.text}"
                for chunk, result in zip(chunks, results, strict=True)
            ]

            from api.app.rag.qdrant_store import delete_doc, upsert_chunks

            embedded = _get_embedder().encode(texts)
            delete_doc(doc_id_for(str(path)))
            report.upserted_chunks += upsert_chunks(
                payloads,
                [e.dense for e in embedded],
                [e.sparse for e in embedded],
            )

            manifest[str(path)] = doc_hash
            flush_manifest(manifest)
            report.ocr_files += ocr
            log.info("ingested", file=path.name, chunks=len(chunks))

        except ParserError as exc:
            report.errors.append((path.name, f"{type(exc).__name__}: {exc}"))
            log.warning("parse failed", file=path.name, error=str(exc))
        except HeaderGenerationError as exc:
            # Kept out of the manifest, so the next run retries this file.
            # 매니페스트에 넣지 않으므로 다음 실행에서 이 파일을 다시 시도한다.
            report.errors.append((path.name, f"{type(exc).__name__}: {exc}"))
            log.warning("doc description failed", file=path.name, error=str(exc))
            backend_failures += 1
            if backend_failures >= settings.header_abort_after_failures:
                report.aborted = (
                    f"{backend_failures} files in a row failed on header backend "
                    f"{settings.header_backend}"
                )
                log.error("ingest aborted", reason=report.aborted)
                break
        except Exception as exc:
            report.errors.append((path.name, f"{type(exc).__name__}: {exc}"))
            log.error("ingest failed", file=path.name, error=str(exc))

    if not dry_run:
        # Lazy import: kg.build reads the manifest through this module.
        # 지연 임포트: kg.build가 이 모듈로 매니페스트를 읽는다.
        from api.app.kg.build import refresh_after_change

        report.graph = refresh_after_change()
    return report
