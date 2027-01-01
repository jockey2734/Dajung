"""Words that ask for the answer as a file (운하 2027-01-01).

답을 파일로 달라는 말 (운하 2027-01-01).

A message is a create request only when it names a file: "워드로", "PDF로", "파일로",
"문서로". "공지 써줘" names none and stays a chat answer (운하 2027-01-01, plan choice
1-A). The router's model proposes the route; these rules are the check on it and the
fallback when the model is down.

파일을 가리키는 말("워드로", "PDF로", "파일로", "문서로")이 있을 때만 제작 요청이다.
"공지 써줘"에는 그런 말이 없어 채팅 답으로 남는다 (운하 2027-01-01, 계획서 1-A). 라우트는
라우터 모델이 내고, 이 규칙은 그 결과를 확인하는 데와 모델이 내려갔을 때 쓴다.
"""

from __future__ import annotations

import re

_PDF = re.compile(r"pdf|피디에프", re.IGNORECASE)
_DOCX = re.compile(r"워드|word|docx", re.IGNORECASE)
_FILE_WORD = re.compile(r"워드|word|docx|pdf|피디에프|파일|문서", re.IGNORECASE)
_MAKE_WORD = re.compile(r"만들어|작성해|정리해|뽑아|써\s*(?:줘|주)")
_CHANGE_WORD = re.compile(r"다시|고쳐|수정|추가|빼\s*(?:줘|주|고)|바꿔|줄여|늘려")
# The closing "… 워드로 만들어줘": the part of the message that is about the file, not
# about what to look up.
# 끝의 "… 워드로 만들어줘": 찾을 내용이 아니라 파일에 대한 부분이다.
_FILE_PHRASE = re.compile(
    r"\s*(?:(?:워드|word|docx|pdf|피디에프)\s*)?(?:파일|문서)?\s*(?:으로|로)\s*"
    r"(?:다시\s*)?(?:만들어|작성해|정리해|뽑아|써)\s*"
    r"(?:줘요|줘|주세요|줄래요|줄래|주실래요|줄 수 있어요|줄 수 있어)?[\s.?!~]*$",
    re.IGNORECASE,
)


def names_a_file(question: str) -> bool:
    """True when the message names a file or a file format.

    메시지가 파일이나 파일 형식을 가리키면 True.
    """
    return _FILE_WORD.search(question) is not None


def keyword_create(question: str) -> bool:
    """The rule used when the model is down: a file word together with a making word.

    모델이 내려갔을 때 쓰는 규칙: 파일을 가리키는 말과 만들라는 말이 같이 있다.
    """
    return names_a_file(question) and _MAKE_WORD.search(question) is not None


def asks_to_change(question: str) -> bool:
    """True when the message asks to change something already made ("다시", "추가").

    이미 만든 것을 바꿔 달라는 말("다시", "추가")이 있으면 True.
    """
    return _CHANGE_WORD.search(question) is not None


def file_format_of(question: str) -> str | None:
    """The format the message names last, or None when it names neither.

    메시지에 마지막으로 나온 형식. 둘 다 없으면 None.
    "워드 말고 PDF로" asks for a PDF: the later word is the one asked for.
    "워드 말고 PDF로"는 PDF를 달라는 말이다: 뒤에 나온 쪽이 요청한 형식이다.
    """
    pdf = [match.start() for match in _PDF.finditer(question)]
    docx = [match.start() for match in _DOCX.finditer(question)]
    if not pdf and not docx:
        return None
    return "pdf" if max(pdf, default=-1) > max(docx, default=-1) else "docx"


def without_file_phrase(question: str) -> str:
    """The message without its closing file phrase; unchanged when nothing would be left.

    끝의 파일 요청 문구를 뗀 메시지. 떼고 나면 남는 게 없으면 그대로 둔다.
    """
    stripped = _FILE_PHRASE.sub("", question).strip()
    return stripped or question
