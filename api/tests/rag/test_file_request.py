"""Words that ask for the answer as a file (운하 2027-01-01).

답을 파일로 달라는 말 (운하 2027-01-01).
"""

from __future__ import annotations

import pytest

from api.app.rag.file_request import (
    asks_to_change,
    file_format_of,
    keyword_create,
    names_a_file,
    without_file_phrase,
)


@pytest.mark.parametrize(
    "question",
    [
        "신입 부원 안내문 워드로 만들어줘",
        "위 내용을 PDF로 정리해줘",
        "회칙 요약을 파일로 뽑아 주세요",
        "이걸 문서로 작성해줘",
        "docx로 써줘",
    ],
)
def test_a_message_that_names_a_file_and_asks_to_make_it_is_a_create_request(
    question: str,
) -> None:
    assert names_a_file(question)
    assert keyword_create(question)


@pytest.mark.parametrize(
    "question",
    ["공지 써줘", "신입 부원 안내문 만들어줘", "회비는 얼마예요?", "표 하나 추가해서 다시"],
)
def test_a_message_that_names_no_file_is_not_a_create_request(question: str) -> None:
    assert not names_a_file(question)
    assert not keyword_create(question)


def test_a_file_word_without_a_making_word_is_not_enough_for_the_keyword_rule() -> None:
    assert names_a_file("회칙 문서 어디 있어요?")
    assert not keyword_create("회칙 문서 어디 있어요?")


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("위 내용을 PDF로 정리해줘", "pdf"),
        ("워드로 만들어줘", "docx"),
        ("Word 파일로 만들어줘", "docx"),
        ("피디에프로 뽑아줘", "pdf"),
        ("파일로 만들어줘", None),
        ("워드 말고 PDF로 만들어줘", "pdf"),
        ("PDF 말고 워드로 만들어줘", "docx"),
    ],
)
def test_the_format_is_the_one_the_message_names_last(question: str, expected: str | None) -> None:
    assert file_format_of(question) == expected


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("신입 부원 안내문 워드로 만들어줘", "신입 부원 안내문"),
        ("위 내용을 PDF로 정리해줘.", "위 내용을"),
        ("회칙 요약을 PDF 파일로 만들어 주세요", "회칙 요약을"),
        ("다도 순서를 문서로 다시 만들어줘", "다도 순서를"),
        ("회비는 얼마예요?", "회비는 얼마예요?"),
        ("PDF로 만들어줘", "PDF로 만들어줘"),
    ],
)
def test_the_closing_file_phrase_is_taken_off_before_scoring(question: str, expected: str) -> None:
    assert without_file_phrase(question) == expected


def test_words_that_ask_to_change_what_was_made() -> None:
    assert asks_to_change("표 하나 추가해서 다시")
    assert asks_to_change("회비 부분 고쳐줘")
    assert asks_to_change("일정은 빼줘")
    assert not asks_to_change("회칙 요약을 PDF로 만들어줘")
