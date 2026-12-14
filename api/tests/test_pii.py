"""PII masking cases (SECURITY.md §8).

PII 마스킹 케이스 (SECURITY.md §8).
"""

from __future__ import annotations

import pytest

from api.app.core.pii import (
    ACCOUNT_MASK,
    PHONE_MASK,
    STUDENT_ID_MASK,
    PiiCounts,
    is_roster,
    mask_numbers,
    mask_pii,
)


def test_phone_masked() -> None:
    assert mask_pii("연락처는 010-9787-0867 입니다") == "연락처는 [전화] 입니다"
    assert mask_pii("01097870867로 전화") == "[전화]로 전화"


def test_email_masked() -> None:
    assert mask_pii("메일은 unha@example.com") == "메일은 [이메일]"


def test_student_id_masked() -> None:
    assert mask_pii("학번 2019310704 확인") == "학번 [학번] 확인"


def test_free_text_names_pass_through() -> None:
    # Names and club roles are operational context, not masked.
    # 이름과 동아리 직책은 업무 맥락이므로 마스킹하지 않는다.
    text = "임운하 회장이 회의에서 말했다"
    assert mask_pii(text) == text


def test_mixed_content() -> None:
    out = mask_pii("김OO(2019310704, kim@skku.edu, 010-1111-2222)")
    assert "[학번]" in out and "[이메일]" in out and "[전화]" in out


def test_answers_mask_accounts_too() -> None:
    assert mask_pii("회비는 토스뱅크 1000-1234-5678") == "회비는 토스뱅크 [계좌]"


# --- mask_numbers: ingest-time masking and roster counts (운하 2026-12-15) ---
# --- mask_numbers: 인제스트 시점 마스킹과 명단 개수 (운하 2026-12-15) ---
# All numbers below are made up.
# 아래 번호는 모두 지어낸 것이다.


def test_student_id_is_ten_digits() -> None:
    text, counts = mask_numbers("홍길동 2099123456 경영학과")
    assert text == f"홍길동 {STUDENT_ID_MASK} 경영학과"
    assert counts == PiiCounts(student_ids=1)


@pytest.mark.parametrize("number", ["123456789", "12345678901"])
def test_other_lengths_are_not_student_ids(number: str) -> None:
    text, counts = mask_numbers(f"번호 {number}")
    assert number in text
    assert counts.student_ids == 0


@pytest.mark.parametrize(
    "phone", ["01012345678", "010-1234-5678", "010.1234.5678", "010 1234 5678"]
)
def test_phone_with_or_without_separators(phone: str) -> None:
    text, counts = mask_numbers(f"연락처: {phone}")
    assert text == f"연락처: {PHONE_MASK}"
    assert counts.phones == 1


def test_phone_is_not_read_as_student_id() -> None:
    text, counts = mask_numbers("01012345678")
    assert text == PHONE_MASK
    assert counts == PiiCounts(phones=1)


@pytest.mark.parametrize(
    "line",
    [
        "토스뱅크 1000-1234-5678",
        "계좌번호: 123-456789-01-234",
        "국민은행 12345678901234 (예금주 다정)",
        "예금주 다정 / 농협 302 1234 5678 91",
    ],
)
def test_account_after_bank_word(line: str) -> None:
    text, counts = mask_numbers(line)
    assert ACCOUNT_MASK in text
    assert not any(ch.isdigit() for ch in text)
    assert counts.accounts == 1


def test_holder_student_id_and_phone_keep_their_own_labels() -> None:
    # Grant forms: 예금주 학번 / 예금주 연락처 sit right after the bank word.
    # 지원금 서식: 예금주 학번·연락처가 은행 단어 바로 뒤에 온다.
    text, counts = mask_numbers("예금주 학번: 2099000001 예금주 연락처: 010-1234-5678")
    assert text == f"예금주 학번: {STUDENT_ID_MASK} 예금주 연락처: {PHONE_MASK}"
    assert counts == PiiCounts(student_ids=1, phones=1)


def test_date_after_bank_word_is_kept() -> None:
    text, counts = mask_numbers("토스뱅크 입금 2026-12-15")
    assert text == "토스뱅크 입금 2026-12-15"
    assert counts.accounts == 0


def test_money_and_short_numbers_are_kept() -> None:
    line = "우리 동아리 2023 결산 수입 3,860,060원, 부원 32명"
    assert mask_numbers(line) == (line, PiiCounts())


def test_number_without_bank_word_is_not_an_account() -> None:
    text, counts = mask_numbers("영수증 번호 12345678")
    assert "12345678" in text
    assert counts.accounts == 0


def test_counts_are_distinct_numbers() -> None:
    _, counts = mask_numbers("2099000001 2099000001 2099000002 01011112222 010-1111-2222")
    assert counts == PiiCounts(student_ids=2, phones=1)


def test_roster_threshold() -> None:
    assert not is_roster(PiiCounts(student_ids=4, phones=4), threshold=5)
    assert is_roster(PiiCounts(student_ids=5), threshold=5)
    assert is_roster(PiiCounts(phones=5), threshold=5)
    assert not is_roster(PiiCounts(accounts=9), threshold=5)


@pytest.mark.parametrize(
    "line",
    [
        "구매처 https://www.coupang.com/vp/products/1?vendorItemId=5268557193&isAdded",
        "![](https://img2.baidu.com/it/u=3945972618,3910753771&fm=253)",
        "smartstore.naver.com/shop/products/4202515868?NaPm=ct",
        "출처 https://m.sohu.com/a/1038458681_575885/",
    ],
)
def test_digits_inside_urls_are_kept(line: str) -> None:
    assert mask_numbers(line) == (line, PiiCounts())


def test_numbers_next_to_a_url_are_still_masked() -> None:
    text, counts = mask_numbers("신청 https://example.com/f?id=1234567890 학번 2099000001")
    assert text == f"신청 https://example.com/f?id=1234567890 학번 {STUDENT_ID_MASK}"
    assert counts == PiiCounts(student_ids=1)
