"""Files made inside an answer and the archive that keeps them, over synthetic data.

답 안에서 만든 파일과 그 보관처인 아카이브 테스트 (합성 데이터).
"""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any

import pymupdf
import pytest
from docx import Document

from api.app import created_files
from api.app.core.config import settings
from api.app.export_docx import build_document_docx
from api.app.export_pdf import build_document_pdf

BODY = """신입 부원을 위한 안내입니다 [1].

## 준비물

- 개인 컵 [1][2]
- 필기구

### 참고

| 항목 | 금액 |
|---|---:|
| 회비 | (확인 필요) |

```
# 이 줄은 제목이 아니다 [3]
```
"""
REFERENCES = [
    {"name": "신입 안내.md", "locator": "1쪽"},
    {"name": "회칙.md", "locator": ""},
]


@pytest.fixture
def archive(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    (tmp_path / created_files.MARKER_NAME).write_text("", encoding="utf-8")
    monkeypatch.setattr(settings, "archive_dir", tmp_path)
    return tmp_path


def _save(**overrides: Any) -> dict[str, Any]:
    values: dict[str, Any] = {
        "title": "신입 부원 안내문",
        "body": BODY,
        "references": REFERENCES,
        "created_on": "2027-01-01",
        "asked_format": "pdf",
        "previous": None,
        "session_id": "session-1",
        "message_id": "message-1",
    }
    values.update(overrides)
    return created_files.save(**values)


def _folder(root: Path, record: dict[str, Any]) -> Path:
    return root / "created" / "2027" / "01" / str(record["id"])


def _docx_lines(data: bytes) -> list[str]:
    document = Document(io.BytesIO(data))
    lines = [paragraph.text for paragraph in document.paragraphs]
    for table in document.tables:
        lines.extend(cell.text for row in table.rows for cell in row.cells)
    return lines


def _open_pdf(data: bytes) -> Any:
    mupdf: Any = pymupdf
    return mupdf.open(stream=data, filetype="pdf")


def _pdf_text(data: bytes) -> str:
    with _open_pdf(data) as document:
        return "\n".join(page.get_text() for page in document)


# ── Title and body ───────────────────────────────────────────────────────────
def test_the_first_heading_is_the_title_and_the_rest_is_the_body() -> None:
    title, body = created_files.split_title("# 신입 부원 **안내문** [1]\n\n본문입니다.", "요청")
    assert title == "신입 부원 안내문"
    assert body == "본문입니다."


def test_without_a_title_line_the_request_is_the_title() -> None:
    title, body = created_files.split_title("본문만 있습니다.", "다도 순서")
    assert title == "다도 순서"
    assert body == "본문만 있습니다."


def test_an_empty_title_falls_back_to_the_default_and_a_long_one_is_cut() -> None:
    assert created_files.split_title("본문", "")[0] == created_files.DEFAULT_TITLE
    long_title, _ = created_files.split_title("# " + "가" * 200, "요청")
    assert len(long_title) == created_files.TITLE_MAX_CHARS


def test_headings_are_lifted_so_the_top_level_is_one_mark() -> None:
    lifted = created_files.promote_headings(BODY)
    assert "\n# 준비물\n" in lifted
    assert "\n## 참고\n" in lifted
    # A line inside a code block is not a heading.
    # 코드 블록 안의 줄은 제목이 아니다.
    assert "# 이 줄은 제목이 아니다 [3]" in lifted


def test_headings_already_at_the_top_level_stay() -> None:
    body = "# 하나\n\n## 둘\n"
    assert created_files.promote_headings(body) == body


def test_citation_markers_leave_with_the_blank_before_them() -> None:
    assert created_files.without_citations("우립니다 [1][2]. 다음 [3]") == "우립니다. 다음"
    assert created_files.without_citations("[안내](https://example.com) 참고 [1]") == (
        "[안내](https://example.com) 참고"
    )
    assert created_files.without_citations("[1](https://example.com)") == (
        "[1](https://example.com)"
    )


# ── Sources and the reply ────────────────────────────────────────────────────
def test_references_name_each_cited_source_once_in_citation_order() -> None:
    citations: list[dict[str, Any]] = [
        {"kind": "doc", "marker": 2, "source_file": "회칙.md", "locator": ""},
        {"marker": 1, "source_file": "신입 안내.md", "locator": "1쪽"},
        {"kind": "doc", "marker": 3, "source_file": "회칙.md", "locator": ""},
        {"kind": "web", "title": "웹 글", "url": "https://example.com"},
        {"kind": "doc", "marker": 4, "source_file": "", "locator": "2쪽"},
    ]
    assert created_files.references_for(citations) == [
        {"name": "회칙.md", "locator": ""},
        {"name": "신입 안내.md", "locator": "1쪽"},
    ]


def test_a_revision_keeps_the_earlier_sources_and_adds_new_ones() -> None:
    merged = created_files.merge_references(
        REFERENCES, [{"name": "회칙.md", "locator": ""}, {"name": "일정.md", "locator": "3쪽"}]
    )
    assert merged == [*REFERENCES, {"name": "일정.md", "locator": "3쪽"}]


def test_the_reply_says_when_no_material_was_found() -> None:
    assert created_files.reply_text("안내문", grounded=True) == "'안내문' 문서를 만들었어요."
    assert created_files.reply_text("안내문", grounded=False) == (
        "'안내문' 문서를 만들었어요. 찾은 자료 없이 대화 내용으로 만들었어요."
    )


def test_the_download_name_keeps_the_title_without_path_characters() -> None:
    assert created_files.download_name("신입 부원 안내문", "docx") == "신입 부원 안내문.docx"
    assert created_files.download_name('회비: "2027/1" 정리?', "pdf") == "회비 2027 1 정리.pdf"
    assert created_files.download_name("...", "pdf") == f"{created_files.DEFAULT_TITLE}.pdf"


# ── The files ────────────────────────────────────────────────────────────────
def test_the_word_file_has_title_date_body_and_sources() -> None:
    data = build_document_docx(
        "신입 부원 안내문",
        "2027-01-01",
        created_files.promote_headings(created_files.without_citations(BODY)),
        ["신입 안내.md (1쪽)", "회칙.md"],
    )
    document = Document(io.BytesIO(data))
    lines = _docx_lines(data)
    assert lines[0] == "신입 부원 안내문"
    assert lines[1] == "만든 날: 2027-01-01"
    assert "신입 부원을 위한 안내입니다." in lines
    assert "참고 자료" in lines
    assert "1.\t신입 안내.md (1쪽)" in lines
    assert "2.\t회칙.md" in lines
    assert "(확인 필요)" in lines
    assert not any("[1]" in line or "[2]" in line for line in lines)
    styles = {
        paragraph.text: paragraph.style.name if paragraph.style else None
        for paragraph in document.paragraphs
    }
    assert styles["신입 부원 안내문"] == "Title"
    assert styles["준비물"] == "Heading 2"
    assert styles["참고 자료"] == "Heading 1"
    # The file carries the document, never a person.
    # 파일에는 문서 정보만 있고 사람 정보는 없다.
    assert document.core_properties.author == "다정 AI"
    assert document.core_properties.title == "신입 부원 안내문"


def test_the_word_file_has_no_sources_heading_without_sources() -> None:
    lines = _docx_lines(build_document_docx("메모", "2027-01-01", "본문입니다.", []))
    assert "참고 자료" not in lines
    assert lines[:3] == ["메모", "만든 날: 2027-01-01", "본문입니다."]


def test_the_pdf_file_has_title_date_body_and_sources() -> None:
    data = build_document_pdf(
        "신입 부원 안내문",
        "2027-01-01",
        created_files.promote_headings(created_files.without_citations(BODY)),
        ["신입 안내.md (1쪽)", "회칙.md"],
    )
    assert data.startswith(b"%PDF")
    text = _pdf_text(data)
    for expected in ("신입", "안내문", "만든 날: 2027-01-01", "준비물", "참고 자료", "회칙.md"):
        assert expected in text
    assert "[1]" not in text and "[2]" not in text
    # Inside a code block the text is left as written.
    # 코드 블록 안의 글은 쓴 그대로 둔다.
    assert "[3]" in text
    with _open_pdf(data) as document:
        assert document.metadata["author"] == "다정 AI"
        assert document.metadata["title"] == "신입 부원 안내문"


# ── The archive ──────────────────────────────────────────────────────────────
def test_saving_writes_one_folder_with_the_document_and_its_record(archive: Path) -> None:
    record = _save()
    folder = _folder(archive, record)
    assert sorted(path.name for path in folder.iterdir()) == [
        "document.docx",
        "document.md",
        "document.pdf",
        "meta.json",
    ]
    assert record == {
        "id": record["id"],
        "title": "신입 부원 안내문",
        "version": 1,
        "replaces": None,
        "formats": ["docx", "pdf"],
        "format": "pdf",
        "created_on": "2027-01-01",
    }
    markdown = (folder / "document.md").read_text(encoding="utf-8")
    assert markdown.startswith("# 신입 부원 안내문\n\n신입 부원을 위한 안내입니다.\n")
    assert "[1]" not in markdown and "[2]" not in markdown
    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    assert meta["references"] == REFERENCES
    assert meta["session_id"] == "session-1" and meta["message_id"] == "message-1"
    assert (folder / "document.pdf").read_bytes().startswith(b"%PDF")


def test_nothing_is_written_without_the_archive_marker(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(settings, "archive_dir", tmp_path)
    with pytest.raises(created_files.ArchiveError):
        _save()
    assert list(tmp_path.iterdir()) == []


def test_a_revision_counts_up_and_points_at_the_file_it_replaces(archive: Path) -> None:
    first = _save()
    second = _save(previous=created_files.load_previous(first), asked_format=None)
    assert second["version"] == 2
    assert second["replaces"] == first["id"]
    assert second["format"] is None
    assert _folder(archive, first).is_dir() and _folder(archive, second).is_dir()


def test_one_format_failing_leaves_the_other(
    archive: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*args: object) -> bytes:
        raise RuntimeError("layout failed")

    monkeypatch.setattr(created_files, "build_document_pdf", broken)
    record = _save()
    assert record["formats"] == ["docx"]
    assert record["format"] is None
    assert created_files.stored_path(record, "docx") is not None
    assert created_files.stored_path(record, "pdf") is None


def test_when_no_format_can_be_built_nothing_is_kept(
    archive: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*args: object) -> bytes:
        raise RuntimeError("layout failed")

    monkeypatch.setattr(created_files, "build_document_pdf", broken)
    monkeypatch.setattr(created_files, "build_document_docx", broken)
    with pytest.raises(created_files.ArchiveError):
        _save()
    assert not (archive / "created").exists()


def test_a_stored_file_is_found_only_by_a_well_formed_record(archive: Path) -> None:
    record = _save()
    assert created_files.stored_path(record, "docx") == _folder(archive, record) / "document.docx"
    assert created_files.stored_path(record, "md") is None
    assert created_files.stored_path({**record, "id": "../../etc"}, "docx") is None
    assert created_files.stored_path({**record, "created_on": "2027-01"}, "docx") is None
    assert created_files.stored_path({**record, "id": "0" * 32}, "docx") is None
    assert created_files.stored_path({}, "docx") is None


def test_the_earlier_file_comes_back_for_a_change_request(archive: Path) -> None:
    record = _save()
    previous = created_files.load_previous(record)
    assert previous is not None
    assert previous["id"] == record["id"]
    assert previous["title"] == "신입 부원 안내문"
    assert previous["version"] == 1
    assert previous["markdown"].startswith("# 신입 부원 안내문\n\n신입 부원을 위한 안내입니다.")
    assert previous["references"] == REFERENCES
    assert created_files.load_previous({**record, "id": "0" * 32}) is None


def test_the_preview_is_the_body_and_the_sources_without_the_title(archive: Path) -> None:
    preview = created_files.preview_markdown(_save())
    assert preview is not None
    assert preview.startswith("신입 부원을 위한 안내입니다.")
    assert "# 신입 부원 안내문" not in preview
    assert preview.rstrip().endswith("## 참고 자료\n\n1. 신입 안내.md (1쪽)\n2. 회칙.md")
    assert created_files.preview_markdown(_save(references=[])) is not None
    assert "참고 자료" not in str(created_files.preview_markdown(_save(references=[])))
