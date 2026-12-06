"""File-list questions answered from file metadata, not chunk text (plan J).

파일 목록 질문은 청크 본문이 아니라 파일 메타데이터로 답한다 (계획 J).
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.rag import file_list as file_list_mod
from api.app.rag.file_list import file_list_answer, is_file_list_question, matching_files

_STAFF = {"id": "user-staff-1", "role": "staff"}
_OWNER = {"id": "user-owner-1", "role": "owner"}


def _doc(
    doc_id: str,
    name: str,
    doc_type: str = "misc",
    category: str = "",
    semester: str | None = None,
    restricted: bool = False,
    allowed: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "doc_id": doc_id,
        "source_file": name,
        "doc_type": doc_type,
        "category": category,
        "semester": semester,
        "restricted": restricted,
        "allowed_users": allowed or [],
    }


_DOCS = [
    _doc("b1", "가상 예산안 1.xlsx", "budget", "재정/예산안", "2024-2"),
    _doc("b2", "가상 예산안 2.xlsx", "budget", "재정/예산안", "2025-1"),
    _doc("b3", "가상 지출 정리.xlsx", "budget", "재정/예산안", "2025"),
    _doc("b4", "가상 예산 메모.md", "misc", "", None),
    _doc("m1", "가상 회의록.docx", "minutes", "운영/회의록", "2025-1"),
    _doc("h1", "가상 인수인계.docx", "handover", "운영/인수인계", "2025-2"),
]


@pytest.mark.parametrize(
    "question",
    [
        "이전에 작성됐던 예산안 파일들 뭐가뭐가 있어",
        "예산 관련 자료 있어?",
        "회의록 파일 목록 보여줘",
        "인수인계 문서는 몇 개야?",
        "어떤 회칙 문서가 있어?",
    ],
)
def test_a_file_list_question_is_recognised(question: str) -> None:
    assert is_file_list_question(question)


@pytest.mark.parametrize(
    "question",
    [
        "회비 관련 자료 알려줘",
        "회칙 문서에 회비는 얼마라고 돼 있어?",
        "세미나 자료 어떤 내용이야?",
        "25-1 예산안 항목들을 리스트로 뽑아봐.",
        "자료에 따르면 세미나는 몇 시야?",
    ],
)
def test_a_content_question_is_not_a_file_list(question: str) -> None:
    # Content questions keep the search path; only "which files" questions list files.
    # 내용 질문은 검색 경로를 그대로 탄다. '어떤 파일' 질문만 파일을 나열한다.
    assert not is_file_list_question(question)


def test_files_match_by_type_category_or_name_newest_first() -> None:
    # Live 2026-12-07: 9 budget files, 8 under 재정/예산안 and 1 with no category.
    # 2026-12-07 실측: budget 파일 9개, 재정/예산안 8개 + 분류 없는 1개.
    found = matching_files("예산안 파일들 뭐가 있어?", _DOCS)
    assert found is not None
    label, files = found
    assert label == "예산"
    # 2025-1, then the year-only 2025, then 2024-2; no semester goes last.
    # 2025-1, 연도만 적힌 2025, 2024-2 순. 학기 없는 파일은 맨 뒤.
    assert [f["doc_id"] for f in files] == ["b2", "b3", "b1", "b4"]


def test_no_topic_or_no_match_returns_none() -> None:
    assert matching_files("어떤 파일들이 있어?", _DOCS) is None
    assert matching_files("부스 자료 뭐 있어?", _DOCS) is None
    assert matching_files("예산 관련 자료 알려줘", _DOCS) is None


def test_the_answer_lists_each_file_once_with_its_marker() -> None:
    files = [_DOCS[1], _DOCS[2], _DOCS[3]]
    answer, sources = file_list_answer("예산", files, limit=20)
    assert answer.splitlines()[0] == "예산 관련 파일은 3개입니다. 최근 학기부터 적었습니다."
    assert "1. 가상 예산안 2.xlsx (2025-1) [1]" in answer
    assert "2. 가상 지출 정리.xlsx (2025) [2]" in answer
    assert "3. 가상 예산 메모.md (학기 미상) [3]" in answer
    assert [s["payload"]["source_file"] for s in sources] == [f["source_file"] for f in files]


def test_a_long_list_points_to_the_files_page() -> None:
    files = [_doc(f"d{i}", f"가상 예산 {i}.xlsx", "budget") for i in range(25)]
    answer, sources = file_list_answer("예산", files, limit=20)
    assert "[20]" in answer and "[21]" not in answer
    assert len(sources) == 20
    assert answer.endswith("나머지 5개는 '파일' 화면에서 볼 수 있습니다.")


def test_restricted_files_are_hidden_even_if_the_store_returns_them(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Second layer, like the permission node: a filter bug must not list a hidden file.
    # 권한 노드처럼 두 번째 겹: 필터 버그가 있어도 숨긴 파일을 나열하지 않는다.
    docs = [
        _doc("open", "가상 예산 공개.xlsx", "budget", semester="2025-1"),
        _doc("shut", "가상 예산 비공개.xlsx", "budget", semester="2025-2", restricted=True),
        _doc("mine", "가상 예산 지정.xlsx", "budget", restricted=True, allowed=["user-staff-1"]),
    ]
    monkeypatch.setattr(file_list_mod, "_scan_docs", lambda user: docs)
    staff = file_list_mod.files_for("예산 파일 뭐 있어?", _STAFF)
    owner = file_list_mod.files_for("예산 파일 뭐 있어?", _OWNER)
    assert staff is not None and owner is not None
    assert [f["doc_id"] for f in staff[1]] == ["open", "mine"]
    assert [f["doc_id"] for f in owner[1]] == ["shut", "open", "mine"]
