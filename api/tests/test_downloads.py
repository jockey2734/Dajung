"""집행부 original-file downloads, shared files and the download record (ADR-042).

집행부 원본 내려받기, 공유 파일, 내려받기 기록 (ADR-042).
Qdrant is faked at the route seam; files live in a temporary data folder.
Qdrant는 라우트 경계에서 가짜로 두고, 파일은 임시 data 폴더에 둔다.
"""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any
from urllib.parse import quote

import pytest
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import FileDownload, User
from api.app.documents import DocumentNotFoundError, document_source
from api.app.downloads import ShareError, browse, shareable_file
from api.app.ingest.metadata import doc_id_for
from api.app.routes import files as files_mod
from api.tests.conftest import ApiHarness

PDF_BYTES = b"%PDF-1.4 test original"


@pytest.fixture
def data_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "data"
    for folder in ("로고", "추가", "사건사고", "uploads", "knowledge", "graph", ".trash"):
        (root / folder).mkdir(parents=True)
    monkeypatch.setattr(settings, "data_dir", root)
    monkeypatch.setattr(settings, "manifest_path", root / ".ingest_manifest.json")
    monkeypatch.setattr(settings, "csv_path", root / "파일목록.csv")
    monkeypatch.setattr(settings, "upload_dir", root / "uploads")
    monkeypatch.setattr(settings, "kg_seeds_path", root / "graph" / "seeds.yaml")
    Image.new("RGBA", (640, 480), (120, 80, 40, 0)).save(root / "로고" / "로고 투명.png")
    (root / "추가" / "부스 안내.pdf").write_bytes(PDF_BYTES)
    (root / "추가" / "기록.db").write_bytes(b"sqlite")
    (root / "사건사고" / "비공개.pdf").write_bytes(PDF_BYTES)
    (root / "추가" / "사건사고").mkdir()
    (root / "추가" / "사건사고" / "메모.pdf").write_bytes(PDF_BYTES)
    (root / "uploads" / "첨부.png").write_bytes(b"x")
    (root / ".trash" / "지운.pdf").write_bytes(PDF_BYTES)
    (root / "파일목록.csv").write_text(
        "번호,파일명,폴더,상대경로,확장자,카테고리,학기,크기(KB),수정일시,비고\n"
        "1,로고 투명.png,로고,로고/로고 투명.png,png,홍보/브랜딩-로고,,1,,PII-정제필요;중복사본\n",
        encoding="utf-8",
    )
    return root


async def _headers(
    factory: async_sessionmaker[AsyncSession], role: str, name: str = "테스트"
) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email=f"{role}@test.local",
            password_hash=hash_password("pw12345678"),
            name=name,
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def _log_rows(factory: async_sessionmaker[AsyncSession]) -> list[FileDownload]:
    async with factory() as session:
        return list((await session.execute(select(FileDownload))).scalars().all())


def _open_doc(monkeypatch: pytest.MonkeyPatch, path: Path, curated: bool = False) -> None:
    monkeypatch.setattr(
        files_mod,
        "load_access",
        lambda doc_id, user: {"source_file": path.name, "curated": curated},
    )
    monkeypatch.setattr(files_mod, "document_source", lambda doc_id: path)


# --- indexed originals: GET /files/{doc_id}/download ---
# --- 색인된 원본: GET /files/{doc_id}/download ---


async def test_staff_downloads_an_original_and_it_is_recorded(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, data_root: Path
) -> None:
    client, factory, _ = api_harness
    original = data_root / "추가" / "부스 안내.pdf"
    _open_doc(monkeypatch, original)
    resp = await client.get("/files/d1/download", headers=await _headers(factory, "staff"))
    assert resp.status_code == 200
    assert resp.content == PDF_BYTES
    assert resp.headers["content-type"] == "application/pdf"
    # The Korean name survives as RFC 5987 filename*.
    # 한글 이름은 RFC 5987 filename*으로 살아남는다.
    assert f"filename*=utf-8''{quote(original.name)}" in resp.headers["content-disposition"]
    assert resp.headers["cache-control"] == "no-store"
    assert resp.headers["x-content-type-options"] == "nosniff"
    rows = await _log_rows(factory)
    assert [(r.kind, r.ref, r.file_name) for r in rows] == [("document", "d1", original.name)]


async def test_numbered_originals_are_not_held_back(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, data_root: Path
) -> None:
    # 운하 2026-12-25 picked 2b without a warning: a file with phone numbers is sent as is.
    # 운하가 2026-12-25에 경고 없는 2b를 골랐다: 전화번호가 든 파일도 그대로 보낸다.
    client, factory, _ = api_harness
    numbered = data_root / "추가" / "연락망.txt"
    numbered.write_text("가상 연락처 010-0000-0000", encoding="utf-8")
    _open_doc(monkeypatch, numbered)
    resp = await client.get("/files/d2/download", headers=await _headers(factory, "staff"))
    assert resp.status_code == 200
    assert "010-0000-0000" in resp.text


async def test_file_the_user_may_not_read_is_404_and_not_recorded(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, data_root: Path
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(files_mod, "load_access", lambda doc_id, user: None)
    resp = await client.get("/files/d1/download", headers=await _headers(factory, "staff"))
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "file_not_found"
    assert await _log_rows(factory) == []


async def test_original_in_a_closed_folder_is_not_sent(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, data_root: Path
) -> None:
    # Ingest never indexes 사건사고 (ADR-013); if a stray entry pointed there, the route
    # still refuses, and the preview does not offer a download.
    # ingest는 사건사고를 색인하지 않는다 (ADR-013). 잘못된 항목이 그곳을 가리켜도 라우트는
    # 거절하고, 미리 보기도 내려받기를 내놓지 않는다.
    client, factory, _ = api_harness
    _open_doc(monkeypatch, data_root / "추가" / "사건사고" / "메모.pdf")
    headers = await _headers(factory, "staff")
    resp = await client.get("/files/d1/download", headers=headers)
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "file_missing"
    assert await _log_rows(factory) == []
    assert files_mod._original_size("d1") is None


async def test_curated_notes_are_not_downloaded(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, data_root: Path
) -> None:
    client, factory, _ = api_harness
    _open_doc(monkeypatch, data_root / "추가" / "부스 안내.pdf", curated=True)
    resp = await client.get("/files/d1/download", headers=await _headers(factory, "staff"))
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "file_not_downloadable"


async def test_missing_original_is_404(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, data_root: Path
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(
        files_mod, "load_access", lambda doc_id, user: {"source_file": "x.pdf", "curated": False}
    )

    def gone(doc_id: str) -> Path:
        raise DocumentNotFoundError(doc_id)

    monkeypatch.setattr(files_mod, "document_source", gone)
    resp = await client.get("/files/d1/download", headers=await _headers(factory, "staff"))
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "file_missing"
    assert await _log_rows(factory) == []


async def test_members_and_strangers_cannot_download(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    assert (await client.get("/files/d1/download")).status_code == 401
    resp = await client.get("/files/d1/download", headers=await _headers(factory, "member"))
    assert resp.status_code == 403


async def test_preview_says_whether_the_original_can_be_downloaded(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, data_root: Path
) -> None:
    client, factory, _ = api_harness
    original = data_root / "추가" / "부스 안내.pdf"

    def preview(curated: bool, locked: bool) -> dict[str, Any]:
        return {
            "doc_id": "d1",
            "source_file": original.name,
            "doc_type": "misc",
            "semester": None,
            "restricted": False,
            "curated": curated,
            "locked": locked,
            "description": None,
            "chunks": [],
        }

    monkeypatch.setattr(files_mod, "document_source", lambda doc_id: original)
    headers = await _headers(factory, "staff")
    monkeypatch.setattr(files_mod, "load_preview", lambda d, u: preview(False, False))
    body = (await client.get("/files/d1", headers=headers)).json()
    assert body["downloadable"] is True and body["file_size"] == len(PDF_BYTES)
    for curated, locked in ((True, False), (False, True)):
        monkeypatch.setattr(
            files_mod, "load_preview", lambda d, u, c=curated, k=locked: preview(c, k)
        )
        body = (await client.get("/files/d1", headers=headers)).json()
        assert body["downloadable"] is False and body["file_size"] is None


def test_document_source_follows_the_manifest_and_stays_inside_data(
    data_root: Path, tmp_path: Path
) -> None:
    inside = data_root / "추가" / "부스 안내.pdf"
    outside = tmp_path / "밖.pdf"
    outside.write_bytes(PDF_BYTES)
    settings.manifest_path.write_text(
        json.dumps({str(inside): "h1", str(outside): "h2"}), encoding="utf-8"
    )
    assert document_source(doc_id_for(str(inside))) == inside.resolve()
    with pytest.raises(DocumentNotFoundError):
        document_source(doc_id_for(str(outside)))
    with pytest.raises(DocumentNotFoundError):
        document_source("unknown")
    inside.unlink()
    with pytest.raises(DocumentNotFoundError):
        document_source(doc_id_for(str(inside)))


# --- shared files ---
# --- 공유 파일 ---


async def test_president_shares_a_picture_and_staff_get_it(
    api_harness: ApiHarness, data_root: Path
) -> None:
    client, factory, _ = api_harness
    admin = await _headers(factory, "president", name="가상 회장")
    staff = await _headers(factory, "staff", name="가상 집행부")
    resp = await client.post(
        "/admin/shared-files",
        json={"path": "로고/로고 투명.png", "note": "지금 로고"},
        headers=admin,
    )
    assert resp.status_code == 201
    shared = resp.json()
    assert shared["available"] is True and shared["added_by"] == "가상 회장"

    listed = (await client.get("/shared-files", headers=staff)).json()["files"]
    assert [(f["name"], f["note"], f["ext"], f["has_thumbnail"]) for f in listed] == [
        ("로고 투명.png", "지금 로고", "png", True)
    ]
    # 집행부 never see where the file sits on the server.
    # 집행부는 파일이 서버 어디에 있는지 보지 못한다.
    assert "path" not in listed[0]

    thumb = await client.get(f"/shared-files/{shared['id']}/thumbnail", headers=staff)
    assert thumb.status_code == 200 and thumb.headers["content-type"] == "image/png"
    small = Image.open(io.BytesIO(thumb.content))
    assert max(small.size) <= 320
    # The large preview keeps this 640px picture whole, and counts as no download either.
    # 큰 미리 보기는 640px 그림을 그대로 주고, 역시 내려받기로 세지 않는다.
    large = await client.get(f"/shared-files/{shared['id']}/preview", headers=staff)
    assert large.status_code == 200 and large.headers["cache-control"] == "no-store"
    assert Image.open(io.BytesIO(large.content)).size == (640, 480)
    assert await _log_rows(factory) == []

    got = await client.get(f"/shared-files/{shared['id']}/download", headers=staff)
    assert got.status_code == 200
    assert got.content == (data_root / "로고" / "로고 투명.png").read_bytes()
    rows = await _log_rows(factory)
    assert [(r.kind, r.ref, r.file_name) for r in rows] == [
        ("shared", shared["id"], "로고 투명.png")
    ]

    log = (await client.get("/admin/downloads", headers=admin)).json()["entries"]
    assert [(e["user_name"], e["user_role"], e["kind"]) for e in log] == [
        ("가상 집행부", "staff", "shared")
    ]


async def test_large_preview_is_shrunk_and_for_staff_and_pictures_only(
    api_harness: ApiHarness, data_root: Path
) -> None:
    client, factory, _ = api_harness
    admin = await _headers(factory, "president")
    member = await _headers(factory, "member")
    Image.new("RGB", (4000, 1000), (1, 2, 3)).save(data_root / "추가" / "현수막.jpg")
    (data_root / "추가" / "깨진 그림.png").write_bytes(b"not a picture")
    ids = {}
    for name in ("현수막.jpg", "깨진 그림.png", "부스 안내.pdf"):
        made = await client.post(
            "/admin/shared-files", json={"path": f"추가/{name}"}, headers=admin
        )
        ids[name] = made.json()["id"]

    banner = f"/shared-files/{ids['현수막.jpg']}/preview"
    got = await client.get(banner, headers=admin)
    assert got.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(got.content)).size == (1600, 400)
    assert (await client.get(banner, headers=member)).status_code == 403
    for name in ("깨진 그림.png", "부스 안내.pdf"):
        refused = await client.get(f"/shared-files/{ids[name]}/preview", headers=admin)
        assert refused.status_code == 404


async def test_picker_thumbnail_follows_the_sharing_rules(
    api_harness: ApiHarness, data_root: Path
) -> None:
    client, factory, _ = api_harness
    owner = await _headers(factory, "owner")
    president = await _headers(factory, "president")
    staff = await _headers(factory, "staff")
    Image.new("RGB", (900, 600), (1, 2, 3)).save(data_root / "추가" / "부스.jpg")

    async def status(path: str, headers: dict[str, str]) -> int:
        resp = await client.get(
            "/admin/shared-files/thumbnail", params={"path": path}, headers=headers
        )
        if resp.status_code == 200:
            assert max(Image.open(io.BytesIO(resp.content)).size) <= 320
        return resp.status_code

    assert await status("추가/부스.jpg", owner) == 200
    assert await status("추가/부스.jpg", staff) == 403
    # This one is tagged as personal data: only 회장, who may share it, sees it.
    # 개인정보 태그가 붙은 그림: 공유할 수 있는 회장만 본다.
    assert await status("로고/로고 투명.png", owner) == 404
    assert await status("로고/로고 투명.png", president) == 200
    for closed in ("uploads/첨부.png", "../밖.png", "추가/없는 그림.png", "추가/부스 안내.pdf"):
        assert await status(closed, president) == 404


@pytest.mark.parametrize(
    ("path", "why"),
    [
        ("사건사고/비공개.pdf", "incident originals (ADR-013)"),
        ("추가/사건사고/메모.pdf", "an incident folder at any depth, like ingest"),
        ("uploads/첨부.png", "chat attachments"),
        (".trash/지운.pdf", "deleted files"),
        ("추가/기록.db", "databases"),
        ("../밖.pdf", "climbing out"),
        ("/etc/passwd", "absolute path"),
        ("추가/없는 파일.pdf", "missing file"),
        ("추가", "a folder"),
    ],
)
async def test_unsafe_or_closed_paths_cannot_be_shared(
    api_harness: ApiHarness, data_root: Path, path: str, why: str
) -> None:
    client, factory, _ = api_harness
    resp = await client.post(
        "/admin/shared-files", json={"path": path}, headers=await _headers(factory, "owner")
    )
    assert resp.status_code == 422, why
    assert resp.json()["error"]["code"] == "bad_path", why


def test_symlinks_are_refused(data_root: Path, tmp_path: Path) -> None:
    secret = tmp_path / "secret.pdf"
    secret.write_bytes(PDF_BYTES)
    (data_root / "추가" / "링크.pdf").symlink_to(secret)
    (data_root / "추가" / "내부링크.pdf").symlink_to(data_root / "추가" / "부스 안내.pdf")
    with pytest.raises(ShareError):
        shareable_file("추가/링크.pdf")
    with pytest.raises(ShareError):
        shareable_file("추가/내부링크.pdf")


async def test_sharing_twice_conflicts_and_unsharing_closes_the_door(
    api_harness: ApiHarness, data_root: Path
) -> None:
    client, factory, _ = api_harness
    admin = await _headers(factory, "owner")
    staff = await _headers(factory, "staff")
    body = {"path": "추가/부스 안내.pdf"}
    first = (await client.post("/admin/shared-files", json=body, headers=admin)).json()
    again = await client.post("/admin/shared-files", json=body, headers=admin)
    assert again.status_code == 409
    gone = await client.delete(f"/admin/shared-files/{first['id']}", headers=admin)
    assert gone.status_code == 204
    resp = await client.get(f"/shared-files/{first['id']}/download", headers=staff)
    assert resp.status_code == 404


async def test_file_missing_from_disk_is_hidden_from_staff_but_flagged_for_admins(
    api_harness: ApiHarness, data_root: Path
) -> None:
    client, factory, _ = api_harness
    admin = await _headers(factory, "owner")
    staff = await _headers(factory, "staff")
    shared = (
        await client.post("/admin/shared-files", json={"path": "추가/부스 안내.pdf"}, headers=admin)
    ).json()
    (data_root / "추가" / "부스 안내.pdf").unlink()
    assert (await client.get("/shared-files", headers=staff)).json()["files"] == []
    admin_rows = (await client.get("/admin/shared-files", headers=admin)).json()["files"]
    assert [(r["id"], r["available"], r["size"]) for r in admin_rows] == [
        (shared["id"], False, None)
    ]
    resp = await client.get(f"/shared-files/{shared['id']}/download", headers=staff)
    assert resp.status_code == 404


async def test_roles_on_shared_files_and_the_record(
    api_harness: ApiHarness, data_root: Path
) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    member = await _headers(factory, "member")
    assert (await client.get("/shared-files", headers=member)).status_code == 403
    for method, url in (
        ("GET", "/admin/shared-files"),
        ("GET", "/admin/shared-files/browse"),
        ("GET", "/admin/downloads"),
        ("POST", "/admin/shared-files"),
    ):
        resp = await client.request(method, url, headers=staff, json={"path": "추가/부스 안내.pdf"})
        assert resp.status_code == 403, url


async def test_browse_lists_open_folders_files_tags_and_shared_state(
    api_harness: ApiHarness, data_root: Path
) -> None:
    client, factory, _ = api_harness
    admin = await _headers(factory, "president")
    root = (await client.get("/admin/shared-files/browse", headers=admin)).json()
    # Closed and hidden folders never appear in the picker.
    # 닫힌 폴더와 숨은 폴더는 선택기에 나오지 않는다.
    assert root["folders"] == ["로고", "추가"]
    shared = (
        await client.post("/admin/shared-files", json={"path": "로고/로고 투명.png"}, headers=admin)
    ).json()
    logo = (await client.get("/admin/shared-files/browse?path=로고", headers=admin)).json()
    # Category and tags are shown so a roster is not picked by mistake; nothing is blocked.
    # 명단을 잘못 고르지 않게 카테고리와 태그를 보여 준다. 막지는 않는다.
    assert [(f["name"], f["category"], f["tags"], f["shared_id"]) for f in logo["files"]] == [
        ("로고 투명.png", "홍보/브랜딩-로고", ["PII-정제필요", "중복사본"], shared["id"])
    ]
    extra = (await client.get("/admin/shared-files/browse?path=추가", headers=admin)).json()
    # Databases are not shareable, so the picker does not offer them.
    # DB 파일은 공유할 수 없어 선택기에 나오지 않는다.
    assert [f["name"] for f in extra["files"]] == ["부스 안내.pdf"]
    # A nested 사건사고 folder is closed too, as in ingest (ADR-013).
    # 안쪽에 있는 사건사고 폴더도 ingest처럼 닫혀 있다 (ADR-013).
    assert extra["folders"] == []
    for closed in ("사건사고", "추가/사건사고", "uploads", "knowledge", "graph", "../", ".trash"):
        resp = await client.get(f"/admin/shared-files/browse?path={closed}", headers=admin)
        assert resp.status_code == 422, closed


def test_browse_root_shows_no_root_app_files(data_root: Path) -> None:
    (data_root / "timeline.yaml").write_text("x", encoding="utf-8")
    (data_root / "인수인계.pdf").write_bytes(PDF_BYTES)
    result = browse("")
    assert [f.name for f in result.files] == ["인수인계.pdf"]
