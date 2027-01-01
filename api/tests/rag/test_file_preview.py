"""What the 자료 preview says about a document and its pieces (운하 2027-01-01).

자료 미리 보기가 문서와 조각에 대해 보여 주는 글 (운하 2027-01-01).
Access rules for the same function are tested in test_permission.py. Synthetic text only.
같은 함수의 접근 규칙은 test_permission.py가 검증한다. 합성 텍스트만 사용.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.rag import file_preview

_STAFF = {"id": "u1", "role": "staff"}
_META_LINE = "[문서: 합성 회칙.pdf | p.{page} | 분류: 운영/회칙 | 학기: 2099]"


class _Client:
    """Fake store: every content read returns the given chunks.

    가짜 저장소: 본문 읽기마다 주어진 청크를 돌려준다.
    """

    def __init__(self, chunks: list[dict[str, Any]]) -> None:
        self.chunks = chunks

    def collection_exists(self, name: str) -> bool:
        return True

    def scroll(self, **kwargs: Any) -> tuple[list[Any], None]:
        return [type("P", (), {"payload": chunk})() for chunk in self.chunks], None


def _chunk(index: int, sentence: str | None, **extra: Any) -> dict[str, Any]:
    header = _META_LINE.format(page=index + 1)
    if sentence is not None:
        header += f"\n[맥락: {sentence}]"
    return {
        "doc_id": "doc-1",
        "source_file": "합성 회칙.pdf",
        "doc_type": "operation_rule",
        "restricted": False,
        "allowed_users": [],
        "chunk_index": index,
        "locator": f"p.{index + 1}",
        "text": f"합성 본문 {index}",
        "context_header": header,
        **extra,
    }


def _load(monkeypatch: pytest.MonkeyPatch, chunks: list[dict[str, Any]]) -> dict[str, Any]:
    monkeypatch.setattr(file_preview, "get_client", lambda: _Client(chunks))
    preview = file_preview.load_preview("doc-1", _STAFF)
    assert preview is not None
    return preview


def test_description_is_the_document_overview(monkeypatch: pytest.MonkeyPatch) -> None:
    overview = "2099년 합성 회칙입니다. 회원 자격과 임원 선출을 담고 있습니다."
    preview = _load(
        monkeypatch,
        [
            _chunk(1, "임원 선출 부분.", doc_overview=overview),
            _chunk(0, "회원 자격 부분.", doc_overview=overview),
        ],
    )
    assert preview["description"] == overview


def test_description_falls_back_to_the_first_piece_until_the_overview_is_filled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Indexed before doc_overview existed, or the overview call failed ("").
    # doc_overview가 생기기 전에 색인됐거나, 요약 호출이 실패했다("").
    chunks = [_chunk(1, "임원 선출 부분.", doc_overview=""), _chunk(0, "회원 자격 부분.")]
    assert _load(monkeypatch, chunks)["description"] == "회원 자격 부분."


def test_description_is_empty_rather_than_the_metadata_line(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    preview = _load(monkeypatch, [_chunk(0, None)])
    assert preview["description"] is None
    assert preview["chunks"][0]["context"] is None


def test_each_piece_carries_its_own_sentence_in_chunk_order(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    preview = _load(
        monkeypatch,
        [_chunk(2, None), _chunk(0, "회원 자격 부분."), _chunk(1, "임원 선출 부분.")],
    )
    assert [(c["index"], c["locator"], c["context"]) for c in preview["chunks"]] == [
        (0, "p.1", "회원 자격 부분."),
        (1, "p.2", "임원 선출 부분."),
        (2, "p.3", None),
    ]


def test_the_search_metadata_line_never_reaches_the_panel(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for chunks in (
        [_chunk(0, "회원 자격 부분."), _chunk(1, None)],
        [_chunk(0, "회원 자격 부분.", doc_overview="합성 요약.")],
    ):
        preview = _load(monkeypatch, chunks)
        shown = [preview["description"], *(chunk["context"] for chunk in preview["chunks"])]
        assert all("[문서:" not in str(text) and "분류:" not in str(text) for text in shown)
