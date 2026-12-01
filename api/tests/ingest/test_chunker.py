"""Chunker rule cases (Dajung.md §9).

청커 규칙 케이스 (Dajung.md §9).
"""

from __future__ import annotations

from pathlib import Path

from api.app.core.config import settings
from api.app.ingest.chunker import chunk_document
from api.app.ingest.parsers import ParsedDoc


def _doc(text: str, kind: str = "text", pages: list[str] | None = None) -> ParsedDoc:
    return ParsedDoc(source_path=Path("x"), text=text, kind=kind, pages=pages)


def test_markdown_header_split() -> None:
    body = "긴 본문 문장입니다. " * 30  # ~ over min chars per section
    text = f"# 제목\n\n{body}\n\n## 섹션 A\n\n{body}\n\n## 섹션 B\n\n{body}"
    chunks = chunk_document(_doc(text), ".md")
    assert len(chunks) == 3
    assert chunks[1].text.startswith("## 섹션 A")


def test_oversize_section_is_split() -> None:
    para = "가나다라마바사아자차. " * 20
    text = "# 큰 섹션\n\n" + "\n\n".join([para] * 12)  # far beyond chunk_max_chars
    chunks = chunk_document(_doc(text), ".md")
    assert len(chunks) >= 2
    assert all(
        len(c.text) <= settings.chunk_max_chars + settings.chunk_overlap_chars for c in chunks
    )


def test_small_chunks_merged() -> None:
    body = "본문 문장입니다. " * 40
    text = f"# A\n\n{body}\n\n## 짧음\n\n한 줄."
    chunks = chunk_document(_doc(text), ".md")
    # The tiny section must be merged into the previous chunk.
    # 아주 짧은 섹션은 앞 청크에 병합돼야 한다.
    assert len(chunks) == 1
    assert "한 줄." in chunks[0].text


def test_chunk_index_continuous() -> None:
    body = "문장. " * 100
    text = "\n\n".join(f"## S{i}\n\n{body}" for i in range(4))
    chunks = chunk_document(_doc(text), ".md")
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))


def test_pdf_page_locators() -> None:
    pages = ["1쪽 내용입니다. " * 30, "2쪽 내용입니다. " * 30]
    chunks = chunk_document(_doc("\n\n".join(pages), kind="pdf", pages=pages), ".pdf")
    assert chunks[0].locator == "p.1"
    assert chunks[-1].locator == "p.2"


def test_xlsx_header_rows_repeated() -> None:
    header = "| 항목 | 금액 |\n|---|---|"
    rows = "\n".join(f"| 품목{i} | {i}000 |" for i in range(settings.xlsx_row_block * 2 + 5))
    text = f"## 예산\n{header}\n{rows}"
    chunks = chunk_document(_doc(text, kind="office"), ".xlsx")
    assert len(chunks) >= 2
    for c in chunks:
        # Every block must carry the header rows again.
        # 모든 블록이 헤더 행을 다시 갖고 있어야 한다.
        assert c.text.splitlines()[0].startswith("| 항목")
        assert c.locator == "sheet:예산"


def test_pptx_slide_markers() -> None:
    slide = "슬라이드 본문입니다. " * 20
    text = f"<!-- Slide number: 1 -->\n{slide}\n<!-- Slide number: 2 -->\n{slide}"
    chunks = chunk_document(_doc(text, kind="office"), ".pptx")
    assert [c.locator for c in chunks] == ["slide:1", "slide:2"]


# --- leading small pieces (found 2026-12-02: 64 documents lost their opening) ---


def _pdf_doc(pages: list[str]) -> ParsedDoc:
    return _doc("\n\n".join(pages), kind="pdf", pages=pages)


def test_leading_small_pages_are_kept_not_dropped() -> None:
    # Title/agenda slides come first and are short; they used to vanish whenever a
    # full-size page followed (a 14-page deck kept only its last page).
    # 제목·목차 슬라이드는 앞에 있고 짧다. 뒤에 큰 쪽이 오면 사라졌다(14쪽 덱이 마지막
    # 쪽만 남음).
    big = "본문 문장입니다. " * 30
    chunks = chunk_document(_pdf_doc(["표지 제목", "목차 한 줄", big]), ".pdf")
    joined = "\n".join(c.text for c in chunks)
    assert "표지 제목" in joined and "목차 한 줄" in joined
    assert chunks[0].locator == "p.1"


def test_leading_small_pages_become_their_own_chunk_once_big_enough() -> None:
    small = "짧은 쪽 문장. " * 10  # ~90 chars each, under chunk_min_chars
    big = "본문 문장입니다. " * 30
    chunks = chunk_document(_pdf_doc([small, small, small, big]), ".pdf")
    assert [c.locator for c in chunks] == ["p.1", "p.4"]
    assert chunks[0].text.count("짧은 쪽 문장.") == 30


def test_small_pieces_after_a_full_chunk_still_merge_backwards() -> None:
    big = "본문 문장입니다. " * 30
    chunks = chunk_document(_pdf_doc([big, "꼬리 한 줄"]), ".pdf")
    assert len(chunks) == 1
    assert chunks[0].text.endswith("꼬리 한 줄")


def test_whole_document_under_min_is_still_one_chunk() -> None:
    chunks = chunk_document(_pdf_doc(["한 줄", "두 줄"]), ".pdf")
    assert [(c.locator, c.text) for c in chunks] == [("p.1", "한 줄\n\n두 줄")]


def test_leading_small_markdown_section_is_kept() -> None:
    body = "본문 문장입니다. " * 40
    text = f"# 문서 제목\n\n한 줄 소개.\n\n## 본론\n\n{body}"
    chunks = chunk_document(_doc(text), ".md")
    assert "한 줄 소개." in chunks[0].text
