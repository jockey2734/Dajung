"""Confirming minutes: files, search copy, permissions and removal (ADR-048).

회의록 확정: 파일, 검색용 사본, 권한, 빼기 (ADR-048).
"""

from __future__ import annotations

import io
import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import docx
import pymupdf
import pytest
from sqlalchemy import select

from api.app.core.config import settings
from api.app.db.models import FileDownload, MeetingMinutes
from api.app.documents import DocumentNotFoundError, delete_document
from api.app.downloads import is_closed
from api.app.ingest import pipeline
from api.app.ingest.chunker import Chunk
from api.app.ingest.context_header import HeaderResult
from api.app.ingest.exclude import is_excluded
from api.app.ingest.metadata import MINUTES_CATEGORY, build_payload, doc_id_for
from api.app.minutes import final
from api.app.rag import qdrant_store
from api.app.rag.access import may_see
from api.app.rag.member_scope import member_may_see
from api.tests.conftest import ApiHarness
from api.tests.test_minutes import (  # noqa: F401 — autouse fixtures
    MEETING,
    Headers,
    _account,
    _folder,
    archive,
    clock,
    switched_on,
)

Index = dict[str, list[dict[str, Any]]]


@pytest.fixture(autouse=True)
def index(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    archive: Path,  # noqa: F811
) -> Index:
    """The real ingest over a fake model, embedder and vector store.

    가짜 모델·임베더·벡터 저장소 위에서 도는 진짜 인제스트.
    """
    stored: Index = {}

    class Vector:
        dense: list[float] = []
        sparse: dict[int, float] = {}

    class Embedder:
        def encode(self, texts: list[str]) -> list[Vector]:
            return [Vector() for _ in texts]

    def upsert(payloads: list[dict[str, Any]], dense: Any, sparse: Any) -> int:
        stored[payloads[0]["doc_id"]] = payloads
        return len(payloads)

    (tmp_path / "files.csv").write_text("상대경로,파일명,카테고리\na.md,a.md,\n", encoding="utf-8")
    monkeypatch.setattr(settings, "csv_path", tmp_path / "files.csv")
    monkeypatch.setattr(settings, "manifest_path", tmp_path / "manifest.json")
    monkeypatch.setattr(settings, "data_dir", tmp_path.parent)
    monkeypatch.setattr(pipeline, "check_header_backend", lambda: None)
    monkeypatch.setattr(pipeline, "summarize_document", lambda text: "합성 설명")
    monkeypatch.setattr(pipeline, "overview_for_document", lambda *args: "")
    monkeypatch.setattr(pipeline, "_get_embedder", Embedder)
    monkeypatch.setattr(
        pipeline,
        "header_for_chunk",
        lambda chunk, **about: HeaderResult(f"{about['category']} {about['semester']}", False),
    )
    monkeypatch.setattr(qdrant_store, "ensure_collection", lambda: None)
    monkeypatch.setattr(qdrant_store, "delete_doc", lambda doc_id: stored.pop(doc_id, None))
    monkeypatch.setattr(qdrant_store, "upsert_chunks", upsert)
    return stored


BODY = {
    "content": [{"text": "회비는 2만원 * 유지 [확정]"}],
    "todos": [{"text": "포스터 만들기", "department": "홍보부", "done": True}],
}


async def _written(client: Any, headers: Headers, **more: Any) -> dict[str, Any]:
    made = (
        await client.post(
            "/minutes", headers=headers, json={**MEETING, "attendees": [{"name": "합성 회장"}]}
        )
    ).json()
    url = f"/minutes/{made['id']}"
    await client.patch(f"{url}/source", headers=headers, json={"memo": "비밀 메모"})
    saved = await client.patch(url, headers=headers, json={"body": BODY, **more})
    return {**saved.json(), "url": url}


async def _confirm(client: Any, headers: Headers, doc: dict[str, Any]) -> Any:
    return await client.post(
        f"{doc['url']}/final", headers=headers, json={"base_saved_at": doc["saved_at"]}
    )


async def test_confirming_makes_files_and_a_searchable_copy(
    api_harness: ApiHarness, index: Index
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    later = await _account(factory, "staff-next", roster=("2027-1",))
    doc = await _written(client, writer)
    assert (doc["finalized_at"], doc["final_outdated"], doc["index_status"]) == (None, False, None)

    confirmed = await _confirm(client, writer, doc)
    assert confirmed.status_code == 200
    data = confirmed.json()
    assert (data["status"], data["index_status"], data["final_outdated"]) == (
        "final",
        "pending",
        False,
    )
    after = (await client.get(doc["url"], headers=later)).json()
    assert after["index_status"] == "done"

    ((payloads),) = index.values()
    text = "\n".join(payload["text"] for payload in payloads)
    assert "회비는 2만원 * 유지 [확정]" in text
    assert "합성 회장" in text
    assert "비밀 메모" not in text
    first = payloads[0]
    assert first["source_file"] == "2027-01-09 정기 회의.md"
    assert (first["doc_type"], first["category"]) == ("minutes", MINUTES_CATEGORY)
    assert (first["semester"], first["minutes_id"]) == ("2026-2", doc["id"])
    assert first["context_header"] == f"{MINUTES_CATEGORY} 2026-2"
    # Every 집행부 finds it in search; members do not.
    # 집행부는 모두 검색에서 찾고, 일반 부원은 못 찾는다.
    assert may_see(first, {"id": "x", "role": "staff"})
    assert not member_may_see(first)

    word = await client.get(f"{doc['url']}/files/docx", headers=later)
    document = docx.Document(io.BytesIO(word.content))
    paragraphs = [p.text for p in document.paragraphs]
    assert "•\t회비는 2만원 * 유지 [확정]" in paragraphs
    assert "•\t☑ 포스터 만들기 · 홍보부" in paragraphs
    pdf = await client.get(f"{doc['url']}/files/pdf", headers=later)
    page = pymupdf.open(stream=pdf.content)[0].get_text()  # type: ignore[no-untyped-call]
    assert "회비는 2만원 * 유지 [확정]" in page
    assert "비밀 메모" not in page + "".join(paragraphs)
    async with factory() as session:
        taken = (await session.execute(select(FileDownload.file_name))).scalars().all()
    assert sorted(taken) == ["2027-01-09 정기 회의.docx", "2027-01-09 정기 회의.pdf"]

    member = await _account(factory, "member-one", role="member")
    assert (await client.get(f"{doc['url']}/files/pdf", headers=member)).status_code == 403
    assert (await _confirm(client, member, doc)).status_code == 403


async def test_an_edit_waits_for_the_next_confirmation(
    api_harness: ApiHarness,
    index: Index,
    archive: Path,  # noqa: F811
    clock: dict[str, datetime],  # noqa: F811
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _written(client, writer)
    await _confirm(client, writer, doc)

    clock["at"] += timedelta(minutes=1)
    edited = await client.patch(
        doc["url"],
        headers=writer,
        json={"title": "봄 준비 회의", "body": {"content": [{"text": "고친 줄"}]}},
    )
    data = edited.json()
    assert (data["status"], data["final_outdated"]) == ("final", True)
    # The confirmed text is its own version even for the same person a minute later.
    # 같은 사람이 1분 뒤에 고쳐도 확정한 글은 제 판으로 남는다.
    assert data["version"] == doc["version"] + 1
    assert "고친 줄" not in json.dumps(list(index.values()), ensure_ascii=False)

    clock["at"] += timedelta(minutes=1)
    again = await _confirm(client, writer, {**doc, **data})
    assert again.json()["final_outdated"] is False
    # Renamed, so the old copy is gone from the disk, the index and the manifest.
    # 이름이 바뀌었으니 옛 사본은 디스크·색인·매니페스트에서 사라진다.
    ((payloads),) = index.values()
    assert payloads[0]["source_file"] == "봄 준비 회의.md"
    assert "고친 줄" in payloads[0]["text"]
    copies = [path.name for path in (_folder(archive, doc["id"]) / "search").iterdir()]
    assert copies == ["봄 준비 회의.md"]
    assert len(pipeline.load_manifest()) == 1


async def test_confirming_is_refused_when_empty_stale_or_unbuildable(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, index: Index
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    made = (await client.post("/minutes", headers=writer, json=MEETING)).json()
    empty = await _confirm(client, writer, {**made, "url": f"/minutes/{made['id']}"})
    assert empty.json()["error"]["code"] == "minutes_empty"

    doc = await _written(client, writer)
    assert (await client.get(f"{doc['url']}/files/pdf", headers=writer)).status_code == 404
    stale = await _confirm(client, writer, {**doc, "saved_at": "2027-01-01T00:00:00Z"})
    assert stale.status_code == 409

    def broken(*args: object) -> bytes:
        raise RuntimeError("회의록 글이 든 오류")

    monkeypatch.setattr(final, "build_document_pdf", broken)
    failed = await _confirm(client, writer, doc)
    assert failed.json()["error"]["code"] == "minutes_files_failed"
    assert (await client.get(doc["url"], headers=writer)).json()["status"] == "draft"
    assert index == {}


async def test_a_failed_index_is_shown_and_confirming_again_mends_it(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, index: Index
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _written(client, writer)

    def down(text: str) -> str:
        raise RuntimeError("model down")

    with monkeypatch.context() as broken:
        broken.setattr(pipeline, "summarize_document", down)
        await _confirm(client, writer, doc)
    shown = (await client.get(doc["url"], headers=writer)).json()
    assert shown["index_status"] == "failed"
    assert (await client.get(f"{doc['url']}/files/docx", headers=writer)).status_code == 200

    await _confirm(client, writer, doc)
    assert (await client.get(doc["url"], headers=writer)).json()["index_status"] == "done"
    assert len(index) == 1


async def test_deleting_takes_it_out_of_search_and_keeps_the_folder(
    api_harness: ApiHarness,
    monkeypatch: pytest.MonkeyPatch,
    index: Index,
    archive: Path,  # noqa: F811
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    president = await _account(factory, "president-one", role="president")
    doc = await _written(client, writer)
    await _confirm(client, writer, doc)

    def down(doc_id: str) -> None:
        raise RuntimeError("qdrant down")

    with monkeypatch.context() as broken:
        broken.setattr(qdrant_store, "delete_doc", down)
        assert (await client.delete(doc["url"], headers=president)).status_code == 503
    assert (await client.get(doc["url"], headers=writer)).status_code == 200

    assert (await client.delete(doc["url"], headers=president)).status_code == 204
    assert index == {}
    folder = _folder(archive, doc["id"])
    assert (folder / "final.docx").is_file()
    # A later ingest of the whole folder must not bring it back.
    # 뒤에 폴더째 인제스트해도 되살아나지 않는다.
    assert list((folder / "search").iterdir()) == []


async def test_only_the_search_copy_is_open_to_a_whole_ingest(
    api_harness: ApiHarness,
    index: Index,
    archive: Path,  # noqa: F811
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _written(client, writer)
    await _confirm(client, writer, doc)
    index.clear()
    settings.manifest_path.unlink()

    report = pipeline.run_ingest(archive / "minutes", rebuild=True)
    assert report.errors == []
    assert [rows[0]["minutes_id"] for rows in index.values()] == [doc["id"]]
    assert report.excluded["archive"] >= 5

    folder = _folder(archive, doc["id"])
    for name in ("memo.md", "final.docx", "search/deeper/x.md", "history/0001.json"):
        assert is_excluded(folder / name, root=archive, archive=archive) == (True, "archive")
    # Nobody picks archive files as shared files, and 자료 cannot delete minutes.
    # 아카이브 파일은 공유 파일로 고를 수 없고, 자료에서 회의록을 지울 수 없다.
    assert is_closed((folder / "final.docx").resolve())
    (doc_id,) = index
    with pytest.raises(DocumentNotFoundError):
        delete_document(doc_id)


def test_the_semester_comes_from_the_meeting_not_the_date_in_the_name(
    archive: Path,  # noqa: F811
) -> None:
    copy = archive / "minutes/2027-2" / ("a" * 32) / "search" / "2027-10-09 정기 회의.md"
    payload = build_payload(
        copy,
        None,
        Chunk(text="글", chunk_index=0, total_chunks=1, locator=""),
        "hash",
        frontmatter={"semester": "2027-2"},
    )
    assert payload["semester"] == "2027-2"
    assert payload["doc_id"] == doc_id_for(str(copy))


async def test_an_unfinished_index_is_marked_failed_at_startup(
    api_harness: ApiHarness, index: Index
) -> None:
    client, factory, _ = api_harness
    writer = await _account(factory, "staff-writer", roster=("2026-2",))
    doc = await _written(client, writer)
    await _confirm(client, writer, doc)
    async with factory() as session:
        row = (await session.execute(select(MeetingMinutes))).scalar_one()
        row.index_status = "pending"
        await session.commit()
    assert await final.fail_unfinished_minutes_index(factory) == 1
    assert (await client.get(doc["url"], headers=writer)).json()["index_status"] == "failed"
