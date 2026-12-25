"""PII masking for saved messages and for indexed text (SECURITY.md §8).

저장하는 메시지와 색인하는 글의 PII 마스킹 (SECURITY.md §8).
Structured contact/student patterns only. Names and club roles are retained
because they are the expected operating context.
연락처·학번 같은 구조화 패턴만 마스킹한다. 이름과 동아리 직책은
업무 맥락상 보존한다.

Two users share one set of number rules (운하 2026-12-15):
- mask_pii: every messages.content insert (questions and answers), plus emails.
- mask_numbers: ingest, before chunking and the header model. Chat, the file preview,
  citation snippets and the header model all read chunk text, so the numbers are gone
  from everything the app shows. The original file still holds them, and since
  2026-12-25 집행부 and up may download originals (ADR-042, 운하: "Staffs are insider,
  not outsider."). It also counts distinct numbers so ingest can spot rosters (is_roster).
두 곳이 같은 번호 규칙을 쓴다 (운하 2026-12-15):
- mask_pii: 모든 messages.content 기록(질문·답변). 이메일도 가린다.
- mask_numbers: 인제스트에서 청킹·헤더 모델 전에. 채팅·자료 미리 보기·인용 조각·헤더
  모델은 모두 청크 글을 읽으므로 앱이 보여 주는 글에서는 번호가 사라진다. 원본 파일에는
  번호가 그대로 있고, 2026-12-25부터 집행부 이상은 원본을 내려받는다 (ADR-042). 서로
  다른 번호 개수도 세어 인제스트가 명단을 알아보게 한다 (is_roster).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

STUDENT_ID_MASK = "[학번]"
PHONE_MASK = "[전화]"
ACCOUNT_MASK = "[계좌]"
EMAIL_MASK = "[이메일]"

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
# A 학번 is always exactly 10 digits (운하 2026-12-15).
# 학번은 늘 숫자 10자리다 (운하 2026-12-15).
_STUDENT_ID = re.compile(r"(?<!\d)\d{10}(?!\d)")
# A phone number is always 11 digits starting 01x; separators are optional.
# 전화번호는 늘 01x로 시작하는 11자리다. 구분자는 있어도 없어도 된다.
_PHONE = re.compile(r"(?<!\d)01[016789][-. ]?\d{4}[-. ]?\d{4}(?!\d)")
# Account lengths vary by bank, so an account is a digit run that follows a bank word
# within 20 non-digit characters on the same line.
# 계좌 길이는 은행마다 달라서, 같은 줄에서 은행 단어 뒤 숫자 아닌 글자 20자 안에 오는
# 숫자열을 계좌로 본다.
_BANK_WORDS = (
    "계좌|예금주|은행|뱅크|농협|신협|수협|새마을|우체국|국민|신한|우리|하나|기업|"
    "카카오|토스|케이뱅크|SC제일|씨티|부산|대구|경남|광주|전북|제주"
)
_ACCOUNT = re.compile(rf"(?:{_BANK_WORDS})[^\d\n]{{0,20}}(\d[\d -]{{6,22}}\d)")
_ACCOUNT_DIGITS = (8, 16)
# A date such as 2026-12-15 also follows bank words in receipts; never mask it.
# 영수증에서는 2026-12-15 같은 날짜도 은행 단어 뒤에 온다. 날짜는 가리지 않는다.
_DATE = re.compile(r"\d{4}-\d{1,2}-\d{1,2}")
# Shopping links and image links carry long product ids, so digits inside a URL are
# never personal numbers.
# 쇼핑·이미지 링크에는 긴 상품 번호가 들어가므로 URL 안의 숫자는 개인 번호로 보지 않는다.
_URL = re.compile(r"(?:https?://|www\.|\b[\w-]+\.(?:com|net|org|kr)\b)\S*")


@dataclass(frozen=True)
class PiiCounts:
    """Distinct numbers found in one text before masking.

    가리기 전에 글 하나에서 찾은 서로 다른 번호의 개수.
    """

    student_ids: int = 0
    phones: int = 0
    accounts: int = 0


def _mask_accounts(text: str) -> tuple[str, set[str]]:
    found: set[str] = set()

    def replace(match: re.Match[str]) -> str:
        number = match.group(1).strip()
        digits = sum(ch.isdigit() for ch in number)
        low, high = _ACCOUNT_DIGITS
        if not low <= digits <= high or _DATE.fullmatch(number):
            return match.group(0)
        # 예금주 학번 / 예금주 연락처 on grant forms: leave them to the 학번 and phone rules.
        # 지원금 서식의 예금주 학번·연락처는 학번·전화번호 규칙에 맡긴다.
        if _PHONE.fullmatch(number) or _STUDENT_ID.fullmatch(number):
            return match.group(0)
        found.add(re.sub(r"\D", "", number))
        start = match.start(1) - match.start(0)
        return match.group(0)[:start] + ACCOUNT_MASK

    return _ACCOUNT.sub(replace, text), found


def _mask_segment(text: str, accounts: set[str], phones: set[str], ids: set[str]) -> str:
    # Accounts go first so a long account is not half-read as a 학번; phones go
    # before 학번 for the same reason.
    # 긴 계좌가 학번으로 반쯤 읽히지 않게 계좌를 먼저, 같은 이유로 전화번호를 학번보다
    # 먼저 가린다.
    text, found = _mask_accounts(text)
    accounts |= found
    phones |= {re.sub(r"\D", "", m) for m in _PHONE.findall(text)}
    text = _PHONE.sub(PHONE_MASK, text)
    ids |= set(_STUDENT_ID.findall(text))
    return _STUDENT_ID.sub(STUDENT_ID_MASK, text)


def mask_numbers(text: str) -> tuple[str, PiiCounts]:
    """Return the text with accounts, phones and 학번 masked, plus what was found.

    계좌·전화번호·학번을 가린 글과 찾은 개수를 돌려준다.
    URLs are left as they are (their digits are product or page ids).
    URL은 그대로 둔다 (그 안의 숫자는 상품·페이지 번호다).
    """
    accounts: set[str] = set()
    phones: set[str] = set()
    ids: set[str] = set()
    parts: list[str] = []
    last = 0
    for url in _URL.finditer(text):
        parts.append(_mask_segment(text[last : url.start()], accounts, phones, ids))
        parts.append(url.group(0))
        last = url.end()
    parts.append(_mask_segment(text[last:], accounts, phones, ids))
    return "".join(parts), PiiCounts(len(ids), len(phones), len(accounts))


def mask_pii(text: str) -> str:
    """Mask email, account, phone and student-id patterns in place.

    이메일·계좌·전화번호·학번 패턴을 마스킹한다.
    Applied right before every messages.content insert — the user sees the
    masked version too (single-storage principle).
    모든 messages.content 기록 직전에 적용 — 사용자 화면에도 마스킹본이
    보인다 (단일 저장 원칙).
    """
    return mask_numbers(_EMAIL.sub(EMAIL_MASK, text))[0]


def is_roster(counts: PiiCounts, threshold: int) -> bool:
    """A document listing many people: at least `threshold` distinct 학번 or phones.

    여러 사람을 담은 문서: 서로 다른 학번이나 전화번호가 `threshold`개 이상.
    """
    return counts.student_ids >= threshold or counts.phones >= threshold
