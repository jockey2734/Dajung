"""Contextual Retrieval prompts and post-processing with a fake model. Synthetic text only.

가짜 모델로 검증하는 Contextual Retrieval 프롬프트·후처리. 합성 텍스트만 사용.
Which model runs and how its reply is cleaned is tested in test_header_backend.py.
어느 모델이 도는지, 응답을 어떻게 다듬는지는 test_header_backend.py가 검증한다.
"""

from __future__ import annotations

import pytest

from api.app.core.config import settings
from api.app.ingest import context_header
from api.app.ingest.chunker import Chunk
from api.app.ingest.context_header import HeaderResult
from api.app.ingest.header_backend import HeaderGenerationError
from api.app.ingest.terms import parse_terms

_TERMS = parse_terms(
    {
        "unify": {"동아리방": ["동아리실", "동방"]},
        "conditional": [
            {"wrong": "사무실", "right": "동아리방", "when_source_has": ["동아리방", "동방"]}
        ],
        "protect": ["동방미인"],
        "keep": ["집행부", "동비"],
    }
)

_BASE = "[문서: 행사_기획서.md | sec:0 | 분류: 운영/활동계획-일정 | 학기: 2099-1]"


class _FakeModel:
    """Stands in for header_backend.generate_text: records prompts, replies or raises.

    header_backend.generate_text 대역: 프롬프트를 기록하고 답하거나 예외를 낸다.
    """

    def __init__(self) -> None:
        self.reply = ""
        self.error: Exception | None = None
        self.prompts: list[str] = []

    def __call__(self, prompt: str) -> str:
        self.prompts.append(prompt)
        if self.error is not None:
            raise self.error
        return self.reply


@pytest.fixture
def model(monkeypatch: pytest.MonkeyPatch) -> _FakeModel:
    fake = _FakeModel()
    monkeypatch.setattr(context_header, "generate_text", fake)
    monkeypatch.setattr(context_header, "get_terms", lambda: _TERMS)
    monkeypatch.setattr(settings, "header_backend", "local")
    return fake


def _chunk(text: str) -> Chunk:
    return Chunk(text=text, chunk_index=0, total_chunks=1, locator="sec:0")


def _header(
    chunk_text: str, source_file: str = "행사_기획서.md", summary: str = "기획서."
) -> HeaderResult:
    return context_header.header_for_chunk(
        _chunk(chunk_text),
        source_file=source_file,
        category="운영/활동계획-일정",
        semester="2099-1",
        doc_summary=summary,
    )


# --- document description ---


def test_summary_prompt_asks_what_the_document_is(model: _FakeModel) -> None:
    model.reply = "행사 기획서."
    context_header.summarize_document("OT 진행 계획과 집행부 역할 분담.")
    prompt = model.prompts[0]
    assert "어떤 문서인지 설명하세요" in prompt
    assert "사람 이름은 쓰지 말고" in prompt
    assert "원문 표기 그대로 쓰세요" in prompt
    assert "원문 표기 그대로 쓸 용어: OT, 집행부\n\n문서:\nOT 진행 계획" in prompt


def test_summary_prompt_has_no_term_line_when_nothing_found(model: _FakeModel) -> None:
    model.reply = "안내문."
    context_header.summarize_document("차 우리는 온도 안내.")
    prompt = model.prompts[0]
    assert "쓸 용어:" not in prompt
    assert "쓰세요.\n\n문서:\n차 우리는 온도 안내." in prompt


def test_summary_terms_come_from_the_text_sent(model: _FakeModel) -> None:
    model.reply = "안내문."
    cut = context_header._DOC_SUMMARY_MAX_CHARS
    context_header.summarize_document("가" * cut + " OT")
    assert "쓸 용어:" not in model.prompts[0]


def test_summary_output_is_unified(model: _FakeModel) -> None:
    model.reply = "동아리실 사용 규칙과 동방미인 시음 공지."
    out = context_header.summarize_document("동방 사용 규칙. 동방미인 시음.")
    assert out == "동아리방 사용 규칙과 동방미인 시음 공지."


def test_summary_conditional_fix_checks_the_body(model: _FakeModel) -> None:
    model.reply = "사무실 이용 수칙."
    assert context_header.summarize_document("동방 퇴실 수칙.") == "동아리방 이용 수칙."
    assert context_header.summarize_document("정규활동 공지.") == "사무실 이용 수칙."


def test_summary_failure_raises(model: _FakeModel) -> None:
    # The pipeline fails the file and retries it next run (ADR-031).
    # 파이프라인이 그 파일을 실패로 두고 다음 실행에서 재시도한다 (ADR-031).
    model.error = HeaderGenerationError("local header call failed: ReadTimeout")
    with pytest.raises(HeaderGenerationError):
        context_header.summarize_document("본문")


def test_summary_is_empty_without_a_call_when_backend_off(
    model: _FakeModel, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "header_backend", "off")
    assert context_header.summarize_document("본문") == ""
    assert model.prompts == []


# --- chunk header ---


def test_header_prompt_carries_description_and_role_question(model: _FakeModel) -> None:
    model.reply = "기획서 중 일정 부분."
    _header("일정표와 준비물.", summary="행사 기획서.")
    prompt = model.prompts[0]
    assert "문서 설명: 행사 기획서." in prompt
    assert "어떤 부분이며 어떤 역할을 하는지" in prompt
    assert f"{settings.header_context_max_chars}자 이내" in prompt
    assert "사람 이름은 쓰지 말고" in prompt
    assert prompt.endswith("청크:\n일정표와 준비물.")


def test_header_terms_include_file_name(model: _FakeModel) -> None:
    model.reply = "OT 자료 중 일정 부분."
    _header("동비 납부 일정.", source_file="OT_자료.md")
    assert "원문 표기 그대로 쓸 용어: OT, 동비\n\n청크:" in model.prompts[0]


def test_header_output_is_unified_and_wrapped(model: _FakeModel) -> None:
    model.reply = "사무실 수칙 중 퇴실 점검 부분."
    result = _header("동방 퇴실 시 전등을 끈다.")
    assert result.header.endswith("\n[맥락: 동아리방 수칙 중 퇴실 점검 부분.]")
    assert result.failed is False


def test_header_conditional_fix_checks_the_chunk(model: _FakeModel) -> None:
    model.reply = "사무실 수칙 부분."
    assert "[맥락: 사무실 수칙 부분.]" in _header("정규활동 일정.").header


def test_header_is_cut_to_max_chars(model: _FakeModel, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "header_context_max_chars", 10)
    model.reply = "가" * 30
    assert _header("본문").header.endswith(f"[맥락: {'가' * 10}]")


def test_header_failure_keeps_base_line_and_is_flagged(model: _FakeModel) -> None:
    model.error = HeaderGenerationError("local header call failed: ReadTimeout")
    assert _header("본문") == HeaderResult(_BASE, failed=True)


def test_header_skips_model_without_summary(model: _FakeModel) -> None:
    assert _header("본문", summary="") == HeaderResult(_BASE, failed=False)
    assert model.prompts == []


# --- first header line: semester (embedded, so sparse search matches "2099-1") ---


@pytest.mark.parametrize(
    ("semester", "expected"),
    [
        ("2099-1", "[문서: a.md | sec:0 | 분류: 운영/회칙 | 학기: 2099-1]"),
        ("2097", "[문서: a.md | sec:0 | 분류: 운영/회칙 | 학기: 2097]"),
        (None, "[문서: a.md | sec:0 | 분류: 운영/회칙]"),
    ],
)
def test_first_line_carries_semester_when_known(
    model: _FakeModel, semester: str | None, expected: str
) -> None:
    result = context_header.header_for_chunk(
        _chunk("본문"), source_file="a.md", category="운영/회칙", semester=semester, doc_summary=""
    )
    assert result == HeaderResult(expected, failed=False)


def test_first_line_marks_pages_read_by_ocr(model: _FakeModel) -> None:
    # Vision OCR can misread; the marker reaches the reranker and the answer model.
    # 비전 판독은 잘못 읽을 수 있다 — 표시가 리랭커와 답변 모델에 전달된다.
    result = context_header.header_for_chunk(
        _chunk("본문"),
        source_file="a.pdf",
        category="운영/회칙",
        semester="2099-1",
        doc_summary="",
        ocr=True,
    )
    assert result == HeaderResult(
        "[문서: a.pdf | sec:0 | 분류: 운영/회칙 | 학기: 2099-1 | OCR]", False
    )


# --- document overview for the 자료 preview (운하 2027-01-01) ---


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        (f"{_BASE}\n[맥락: 기획서 중 일정 부분.]", "기획서 중 일정 부분."),
        (f"{_BASE}\n[맥락: 첫 줄\n둘째 줄 [표] 포함.]\n", "첫 줄\n둘째 줄 [표] 포함."),
        (_BASE, ""),
        ("", ""),
    ],
)
def test_context_of_reads_only_the_model_line(header: str, expected: str) -> None:
    assert context_header.context_of(header) == expected


def _overview(headers: list[str], semester: str | None = "2099-1") -> str:
    return context_header.overview_for_document(
        "OT_자료.md", "운영/활동계획-일정", semester, headers
    )


def test_overview_prompt_lists_chunk_lines_in_order_without_metadata(model: _FakeModel) -> None:
    model.reply = "2099년 1학기 OT 자료입니다. 일정과 납부 안내를 담고 있습니다."
    out = _overview(
        [f"{_BASE}\n[맥락: 일정 부분.]", _BASE, f"{_BASE}\n[맥락: 동비 납부 안내 부분.]"]
    )
    prompt = model.prompts[0]
    assert out == model.reply
    assert len(model.prompts) == 1
    assert prompt.endswith(
        "원문 표기 그대로 쓸 용어: OT, 동비\n\n"
        "파일 이름: OT_자료.md\n분류: 운영/활동계획-일정\n학기: 2099-1\n"
        "앞에서부터 나눈 부분별 설명:\n1. 일정 부분.\n2. 동비 납부 안내 부분."
    )
    assert "[문서:" not in prompt
    assert "언제의 어떤 문서인지" in prompt
    assert f"{settings.overview_max_chars}자 이내" in prompt
    assert "사람 이름은 쓰지 말고" in prompt


def test_overview_prompt_says_when_the_semester_is_unknown(model: _FakeModel) -> None:
    model.reply = "안내 자료입니다."
    _overview([f"{_BASE}\n[맥락: 일정 부분.]"], semester=None)
    assert "\n학기: 없음\n" in model.prompts[0]


def test_overview_output_is_unified_and_on_one_line(model: _FakeModel) -> None:
    model.reply = "동아리실 이용 안내입니다.\n퇴실 점검을 담고 있습니다."
    out = _overview([f"{_BASE}\n[맥락: 동방 퇴실 점검 부분.]"])
    assert out == "동아리방 이용 안내입니다. 퇴실 점검을 담고 있습니다."


@pytest.mark.parametrize(
    ("reply", "cut", "expected"),
    [
        # Longer than the cap: cut, then back to the last whole sentence.
        # 상한보다 길다: 자른 뒤 마지막 온전한 문장까지 되돌린다.
        (
            "회칙입니다. 회원 자격을 다룹니다. 임원 선출 절차와 제명",
            22,
            "회칙입니다. 회원 자격을 다룹니다.",
        ),
        # Within the cap but cut mid-sentence by the token limit.
        # 상한 안이지만 토큰 한도 때문에 문장 중간에서 끊겼다.
        ("회칙입니다. 임원 선출 절차와 제명", 300, "회칙입니다."),
        # No sentence end at all: kept as written.
        # 문장 끝이 하나도 없다: 쓴 그대로 둔다.
        ("회칙 안내", 300, "회칙 안내"),
    ],
)
def test_overview_keeps_whole_sentences_only(
    model: _FakeModel, monkeypatch: pytest.MonkeyPatch, reply: str, cut: int, expected: str
) -> None:
    monkeypatch.setattr(settings, "overview_cut_chars", cut)
    model.reply = reply
    assert _overview([f"{_BASE}\n[맥락: 회칙 부분.]"]) == expected


def test_overview_failure_is_empty_and_does_not_raise(model: _FakeModel) -> None:
    # Shown, not embedded: the file is still indexed and the preview falls back.
    # 보여 주기만 하고 임베딩하지 않는다: 파일은 그대로 색인되고 미리 보기는 대신할 글을 쓴다.
    model.error = HeaderGenerationError("local header call failed: ReadTimeout")
    assert _overview([f"{_BASE}\n[맥락: 일정 부분.]"]) == ""


def test_overview_makes_no_call_without_chunk_lines_or_backend(
    model: _FakeModel, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert _overview([_BASE, ""]) == ""
    assert _overview([]) == ""
    monkeypatch.setattr(settings, "header_backend", "off")
    assert _overview([f"{_BASE}\n[맥락: 일정 부분.]"]) == ""
    assert model.prompts == []
