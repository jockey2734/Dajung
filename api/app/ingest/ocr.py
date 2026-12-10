"""Read text-less PDF pages with a local vision model (ADR-030 revision, 2026-12-01).

로컬 비전 모델로 텍스트 없는 PDF 쪽을 판독한다 (ADR-030 개정, 2026-12-01).
Each page is drawn to PNG with its long side at pdf_ocr_max_side_px and transcribed
by settings.pdf_ocr_model through Ollama — nothing leaves the server. Vision models
can misread, so callers mark the result as OCR.
쪽마다 긴 변을 pdf_ocr_max_side_px로 맞춘 PNG로 그려 Ollama의 settings.pdf_ocr_model이
옮겨 적는다 — 서버 밖으로 나가는 것은 없다. 비전 모델은 잘못 읽을 수 있으므로
호출부가 결과를 OCR로 표시한다.
"""

from __future__ import annotations

import base64
import io
import re
from pathlib import Path
from typing import Any

from api.app.core.config import settings
from api.app.llm import ollama_client

# Tuned on a synthetic Korean slide (2026-12-01): without the spacing and table rules
# the model dropped every space and wrapped plain lines in a table.
# 합성 한국어 슬라이드로 조정 (2026-12-01): 띄어쓰기·표 규칙이 없으면 공백을 모두
# 지우고 일반 줄을 표로 감쌌다.
OCR_PROMPT = (
    "이 이미지는 문서의 한 페이지입니다. 페이지에 보이는 글자를 그대로 옮겨 적으세요.\n"
    "- 띄어쓰기·줄바꿈·숫자·기호는 이미지에 보이는 대로 쓰세요.\n"
    "- 이미지에 표가 있을 때만 마크다운 표로 쓰고, 일반 글은 줄글 그대로 쓰세요.\n"
    "- 보이지 않는 내용은 지어내지 말고, 설명·요약·해석을 덧붙이지 마세요.\n"
    "- 읽을 수 없는 부분은 [판독 불가]로 쓰세요. 글자가 없으면 아무것도 쓰지 마세요."
)

# Chat pictures: tea bags, cans and bottle labels, often in Chinese or Japanese.
# 채팅 사진: 차 봉지·캔·병 라벨. 중국어·일본어가 많다.
PICTURE_PROMPT = (
    "이 사진은 동아리 부원이 채팅에 올린 사진입니다 (차 봉지, 커피 원두, 병 라벨 등).\n"
    "1. 먼저 '[사진 속 글자]' 줄 아래에 사진에 보이는 글자를 모두 그대로 옮겨 적으세요.\n"
    "- 한자·일본어·영어는 번역하지 말고 원래 글자 그대로 쓰세요. 간체·번체도 보이는 대로 쓰세요.\n"
    "- 읽을 수 없는 부분은 [판독 불가]로 쓰고, 보이지 않는 글자는 지어내지 마세요.\n"
    "- 글자가 없으면 '(글자 없음)'이라고 쓰세요.\n"
    "2. 그다음 '[사진 설명]' 줄 아래에 무엇이 찍혀 있는지 한두 문장으로 쓰세요."
)

# A whole reply wrapped in a code fence (```markdown … ```).
# 응답 전체를 감싼 코드 펜스 (```markdown … ```).
_FENCE_RE = re.compile(r"\A```[A-Za-z]*\n(.*?)\n?```\Z", re.DOTALL)


class OcrError(RuntimeError):
    """Vision OCR could not read a PDF: backend off, too many pages, or a call failed.

    비전 판독 실패: 백엔드 꺼짐, 쪽수 초과, 또는 호출 실패.
    """


def _page_png(page: Any) -> str:
    """Draw one page to base64 PNG with its long side at pdf_ocr_max_side_px.

    한 쪽을 긴 변이 pdf_ocr_max_side_px인 base64 PNG로 그린다.
    """
    import pymupdf

    zoom = settings.pdf_ocr_max_side_px / max(page.rect.width, page.rect.height)
    pixmap = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))  # type: ignore[no-untyped-call]
    return base64.b64encode(pixmap.tobytes("png")).decode("ascii")


def _clean(reply: str) -> str:
    text = reply.strip()
    fenced = _FENCE_RE.match(text)
    return fenced.group(1).strip() if fenced else text


def ocr_pdf_pages(path: Path) -> list[str]:
    """Transcribe every page of a PDF with the local vision model, in page order.

    로컬 비전 모델로 PDF의 모든 쪽을 쪽 순서대로 옮겨 적는다.
    Raises OcrError carrying the error type only — never page text.
    오류 종류만 담은 OcrError를 낸다 — 쪽 본문은 넣지 않는다.
    """
    if settings.pdf_ocr_backend == "off":
        raise OcrError("pdf ocr backend is off")
    import pymupdf

    pages: list[str] = []
    with pymupdf.open(path) as doc:  # type: ignore[no-untyped-call]
        if doc.page_count > settings.pdf_ocr_max_pages:
            raise OcrError(
                f"{doc.page_count} pages is over pdf_ocr_max_pages {settings.pdf_ocr_max_pages}"
            )
        for number, page in enumerate(doc, start=1):
            try:
                reply = ollama_client.chat_once(
                    settings.ollama_base_url,
                    settings.pdf_ocr_model,
                    OCR_PROMPT,
                    max_tokens=settings.max_tokens_ocr,
                    timeout_s=settings.pdf_ocr_timeout_s,
                    images=[_page_png(page)],
                )
            except Exception as exc:
                raise OcrError(f"page {number} ocr call failed: {type(exc).__name__}") from exc
            pages.append(_clean(reply))
    return pages


def _picture_png(data: bytes) -> str:
    """Upright, downsized base64 PNG of one uploaded picture.

    업로드 사진 하나를 바로 세우고 줄인 base64 PNG.
    Phones store rotation in EXIF; the long side is capped at picture_max_side_px.
    휴대폰은 회전을 EXIF에 담는다. 긴 변은 picture_max_side_px로 줄인다.
    """
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(data)) as raw:
        image = ImageOps.exif_transpose(raw).convert("RGB")
    side = settings.picture_max_side_px
    image.thumbnail((side, side))
    out = io.BytesIO()
    image.save(out, format="PNG")
    return base64.b64encode(out.getvalue()).decode("ascii")


def read_picture(data: bytes) -> str:
    """Transcribe and briefly describe one chat picture with the local vision model.

    채팅 사진 하나를 로컬 비전 모델로 옮겨 적고 짧게 설명한다.
    Nothing leaves the server. Raises OcrError carrying the error type only.
    서버 밖으로 나가는 것은 없다. 오류 종류만 담은 OcrError를 낸다.
    """
    if settings.pdf_ocr_backend == "off":
        raise OcrError("picture reading is off")
    try:
        png = _picture_png(data)
    except Exception as exc:
        raise OcrError(f"picture decode failed: {type(exc).__name__}") from exc
    try:
        reply = ollama_client.chat_once(
            settings.ollama_base_url,
            settings.pdf_ocr_model,
            PICTURE_PROMPT,
            max_tokens=settings.max_tokens_ocr,
            timeout_s=settings.picture_read_timeout_s,
            images=[png],
        )
    except Exception as exc:
        raise OcrError(f"picture ocr call failed: {type(exc).__name__}") from exc
    text = _clean(reply)
    if not text:
        raise OcrError("picture ocr returned nothing")
    return text
