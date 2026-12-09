"""Greetings and thanks get a short reply without a document search.

인사·감사 말에는 자료 검색 없이 짧게 답한다.
On 2026-12-09 "안녕" was routed as unclear → knowledge search and came back as a long
report built from random documents (including a member roster). Only a message that is
nothing but one of these phrases counts; anything more is a real question.
2026-12-09 "안녕"이 unclear → 지식 검색으로 가서 아무 자료(부원 명단 포함)로 만든 긴
보고서가 됐다. 메시지 전체가 아래 말 하나일 때만 해당하고, 조금이라도 더 있으면 진짜
질문이다.
"""

from __future__ import annotations

import re

_PHRASES = frozenset(
    {
        "안녕",
        "안녕하세요",
        "안녕하십니까",
        "안뇽",
        "하이",
        "ㅎㅇ",
        "hi",
        "hello",
        "hey",
        "반가워",
        "반가워요",
        "반갑습니다",
        "고마워",
        "고마워요",
        "고맙습니다",
        "감사",
        "감사해요",
        "감사합니다",
        "ㄱㅅ",
        "땡큐",
        "thanks",
        "thank you",
        "thx",
        "수고했어",
        "수고했어요",
        "수고하셨습니다",
        "잘자",
        "잘 자",
        "좋아",
        "좋아요",
        "알겠어",
        "알겠어요",
        "알겠습니다",
        "오케이",
        "ok",
        "okay",
        "ㅇㅋ",
    }
)
# Punctuation and emoticons, then laughter (ㅋ·ㅎ) — checked second so "ㅇㅋ" keeps its ㅋ.
# 문장부호·이모티콘, 다음에 웃음(ㅋ·ㅎ) — 두 번째로 확인해 "ㅇㅋ"의 ㅋ이 남는다.
_PUNCT = re.compile(r"[\s!?.~,^♡♥😊🙂👍ㅠㅜ]+")
_LAUGH = re.compile(r"[ㅎㅋ]+")


def is_small_talk(text: str) -> bool:
    """True when the whole message is a greeting, thanks or a plain acknowledgement.

    메시지 전체가 인사·감사·단순 맞장구면 True.
    """
    core = _PUNCT.sub(" ", text.lower()).strip()
    if core in _PHRASES:
        return True
    return _PUNCT.sub(" ", _LAUGH.sub(" ", core)).strip() in _PHRASES
