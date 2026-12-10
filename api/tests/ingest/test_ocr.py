"""Vision OCR of text-less PDFs with a fake model and synthetic blank PDFs.

가짜 모델과 합성 빈 PDF로 검증하는 텍스트 없는 PDF의 비전 판독.
"""

from __future__ import annotations

import base64
import struct
from pathlib import Path
from typing import Any

import httpx
import pytest

from api.app.core.config import settings
from api.app.ingest.ocr import OCR_PROMPT, PICTURE_PROMPT, OcrError, ocr_pdf_pages, read_picture
from api.app.llm import ollama_client


def _pdf(tmp_path: Path, pages: int, width: float = 842, height: float = 595) -> Path:
    import pymupdf

    doc = pymupdf.open()  # type: ignore[no-untyped-call]
    for _ in range(pages):
        doc.new_page(width=width, height=height)
    target = tmp_path / "scan.pdf"
    doc.save(target)  # type: ignore[no-untyped-call]
    return target


class _FakeVision:
    """Stands in for ollama_client.chat_once: records calls, replies in order or raises.

    ollama_client.chat_once 대역: 호출을 기록하고 차례로 답하거나 예외를 낸다.
    """

    def __init__(self, replies: list[str], error: Exception | None = None) -> None:
        self.replies = list(replies)
        self.error = error
        self.calls: list[dict[str, Any]] = []

    def __call__(self, *args: Any, **kwargs: Any) -> str:
        self.calls.append({"args": args, "kwargs": kwargs})
        if self.error is not None:
            raise self.error
        return self.replies.pop(0)


@pytest.fixture
def vision(monkeypatch: pytest.MonkeyPatch) -> _FakeVision:
    fake = _FakeVision(["첫 쪽 글자", "둘째 쪽 글자"])
    monkeypatch.setattr(settings, "pdf_ocr_backend", "local")
    monkeypatch.setattr(ollama_client, "chat_once", fake)
    return fake


def _png_size(encoded: str) -> tuple[int, int]:
    # PNG IHDR: width and height are big-endian uint32 at bytes 16–24.
    # PNG IHDR: 너비·높이는 16–24바이트의 빅엔디언 uint32다.
    width, height = struct.unpack(">II", base64.b64decode(encoded)[16:24])
    return width, height


def test_pages_are_read_in_order_with_ocr_settings(vision: _FakeVision, tmp_path: Path) -> None:
    assert ocr_pdf_pages(_pdf(tmp_path, pages=2)) == ["첫 쪽 글자", "둘째 쪽 글자"]
    assert len(vision.calls) == 2
    for call in vision.calls:
        assert call["args"] == (settings.ollama_base_url, settings.pdf_ocr_model, OCR_PROMPT)
        assert call["kwargs"]["max_tokens"] == settings.max_tokens_ocr
        assert call["kwargs"]["timeout_s"] == settings.pdf_ocr_timeout_s
        assert len(call["kwargs"]["images"]) == 1


@pytest.mark.parametrize(("width", "height"), [(842, 595), (595, 842), (300, 200)])
def test_page_image_long_side_matches_the_cap(
    vision: _FakeVision, tmp_path: Path, width: float, height: float
) -> None:
    vision.replies = ["글자"]
    ocr_pdf_pages(_pdf(tmp_path, pages=1, width=width, height=height))
    png_width, png_height = _png_size(vision.calls[0]["kwargs"]["images"][0])
    assert abs(max(png_width, png_height) - settings.pdf_ocr_max_side_px) <= 1


def test_prompt_keeps_spacing_and_forbids_invention() -> None:
    assert "띄어쓰기" in OCR_PROMPT
    assert "지어내지" in OCR_PROMPT
    assert "[판독 불가]" in OCR_PROMPT


def test_code_fences_and_outer_space_are_removed(vision: _FakeVision, tmp_path: Path) -> None:
    vision.replies = ["```markdown\n| 항목 | 담당 |\n|---|---|\n```\n", "  \n"]
    assert ocr_pdf_pages(_pdf(tmp_path, pages=2)) == ["| 항목 | 담당 |\n|---|---|", ""]


def test_call_failure_raises_ocr_error_with_type_only(vision: _FakeVision, tmp_path: Path) -> None:
    vision.error = httpx.ReadTimeout("slow")
    with pytest.raises(OcrError) as caught:
        ocr_pdf_pages(_pdf(tmp_path, pages=2))
    assert str(caught.value) == "page 1 ocr call failed: ReadTimeout"
    assert isinstance(caught.value.__cause__, httpx.ReadTimeout)


def test_too_many_pages_fails_before_any_call(
    vision: _FakeVision, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "pdf_ocr_max_pages", 1)
    with pytest.raises(OcrError, match="2 pages is over pdf_ocr_max_pages 1"):
        ocr_pdf_pages(_pdf(tmp_path, pages=2))
    assert vision.calls == []


def test_off_backend_makes_no_call(
    vision: _FakeVision, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "pdf_ocr_backend", "off")
    with pytest.raises(OcrError, match="off"):
        ocr_pdf_pages(_pdf(tmp_path, pages=1))
    assert vision.calls == []


def _photo(width: int, height: int, *, rotate_exif: bool = False) -> bytes:
    import io

    from PIL import Image

    image = Image.new("RGB", (width, height), "white")
    out = io.BytesIO()
    if rotate_exif:
        # EXIF orientation 6 = the phone was turned; viewers rotate 90° clockwise.
        # EXIF 방향 6 = 휴대폰을 돌려 찍음. 보기 프로그램은 시계 방향 90° 돌린다.
        exif = Image.Exif()
        exif[0x0112] = 6
        image.save(out, format="JPEG", exif=exif)
    else:
        image.save(out, format="PNG")
    return out.getvalue()


def test_picture_is_read_once_with_the_picture_prompt(
    vision: _FakeVision, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "picture_max_side_px", 400)
    vision.replies = ["```\n[사진 속 글자]\n正山小种\n[사진 설명]\n홍차 봉지.\n```"]

    text = read_picture(_photo(1600, 800))

    assert text == "[사진 속 글자]\n正山小种\n[사진 설명]\n홍차 봉지."
    [call] = vision.calls
    assert call["args"][2] == PICTURE_PROMPT
    assert call["kwargs"]["timeout_s"] == settings.picture_read_timeout_s
    assert _png_size(call["kwargs"]["images"][0]) == (400, 200)


def test_picture_exif_rotation_is_applied(
    vision: _FakeVision, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "picture_max_side_px", 400)
    vision.replies = ["글자"]

    read_picture(_photo(400, 200, rotate_exif=True))

    assert _png_size(vision.calls[0]["kwargs"]["images"][0]) == (200, 400)


def test_picture_prompt_keeps_original_script() -> None:
    assert "번역하지 말고" in PICTURE_PROMPT
    assert "지어내지 마세요" in PICTURE_PROMPT


def test_broken_picture_fails_before_any_call(vision: _FakeVision) -> None:
    with pytest.raises(OcrError, match="decode"):
        read_picture(b"\x89PNG\r\n\x1a\nnot really")
    assert vision.calls == []


def test_picture_call_failure_and_empty_reply_raise(vision: _FakeVision) -> None:
    vision.error = httpx.ReadTimeout("slow")
    with pytest.raises(OcrError, match="ReadTimeout"):
        read_picture(_photo(10, 10))
    vision.error = None
    vision.replies = ["   "]
    with pytest.raises(OcrError, match="nothing"):
        read_picture(_photo(10, 10))


def test_picture_reading_off_makes_no_call(
    vision: _FakeVision, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "pdf_ocr_backend", "off")
    with pytest.raises(OcrError):
        read_picture(_photo(10, 10))
    assert vision.calls == []
