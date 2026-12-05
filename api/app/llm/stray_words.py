"""Foreign words the local model slips into Korean answers, and their repair.

로컬 모델이 한국어 답에 섞는 외국어 단어와 그 수리.
qwen3.5:9b now and then writes a Chinese or English word inside a Korean sentence
("커피冲泡 시", "오olong", live 2026-12-05). A word counts as stray when the prompt
(persona, rules, sources, question) never used it, so hanja the club itself writes
(茶情) and names from the sources (Teams) stay. Only the local backend uses this.
qwen3.5:9b는 가끔 한국어 문장 안에 중국어나 영어 단어를 쓴다("커피冲泡 시", "오olong",
2026-12-05 실제). 프롬프트(페르소나·규칙·자료·질문)가 쓰지 않은 단어만 잘못 섞인 것으로
보므로, 동아리가 직접 쓰는 한자(茶情)와 자료에 나온 이름(Teams)은 남는다. 로컬 백엔드만
이것을 쓴다.
"""

from __future__ import annotations

import re

# Appended to every local system prompt; the model still slips sometimes, hence the check.
# 모든 로컬 system 프롬프트 끝에 붙인다. 그래도 가끔 섞어서 검사를 따로 둔다.
LANGUAGE_RULE = (
    "## 언어\n"
    "한국어로만 쓴다. 중국어 단어·한자나 영어 단어를 섞지 않는다. "
    "자료나 질문에 그대로 나온 이름·약어만 원래 표기로 쓴다."
)

_HAN = "㐀-䶿一-鿿豈-﫿"
# Latin words shorter than this (MT, OT, ml, kg) are abbreviations and units, never flagged.
# 이보다 짧은 로마자(MT, OT, ml, kg)는 약어·단위라 잡지 않는다.
_MIN_LATIN = 3
# A stray word plus the Hangul glued to it, so the repair sees "오olong", not "olong".
# 잘못 섞인 단어와 거기 붙은 한글까지 — 수리 쪽이 "olong"이 아니라 "오olong"을 본다.
_TOKEN = re.compile(rf"[가-힣]*(?:(?P<han>[{_HAN}]+)|(?P<latin>[A-Za-z]{{{_MIN_LATIN},}}))[가-힣]*")
_LATIN_WORD = re.compile(r"[A-Za-z]+")
_MARKER = re.compile(r"\[\d+\]")
# A repair this much shorter or longer rewrote more than the stray words.
# 이만큼 짧아지거나 길어진 수리는 단어만이 아니라 글을 고쳐 쓴 것이다.
_MIN_RATIO = 0.7
_MAX_RATIO = 1.3


def stray_words(answer: str, allowed: str) -> list[str]:
    """Chinese runs and Latin words in `answer` that `allowed` never uses, in order.

    `answer`에서 `allowed`가 쓰지 않은 한자 묶음·로마자 단어를 순서대로.
    Each item keeps the Hangul glued to it. Latin words match whole and ignore case.
    항목마다 붙어 있는 한글을 함께 담는다. 로마자 단어는 통째로, 대소문자 무시로 맞춘다.
    """
    allowed_latin = {word.lower() for word in _LATIN_WORD.findall(allowed)}
    found: list[str] = []
    for match in _TOKEN.finditer(answer):
        han, latin = match.group("han"), match.group("latin")
        known = han in allowed if han else latin.lower() in allowed_latin
        if not known and match.group() not in found:
            found.append(match.group())
    return found


def repair_prompt(answer: str, words: list[str]) -> str:
    """Ask the model to rewrite only `words` in Korean and return the whole answer.

    `words`만 한국어로 바꿔 답 전체를 돌려 달라는 요청.
    """
    return (
        "다음 글에서 아래 단어만 뜻이 같은 한국어로 바꿔라. 나머지 글자, 줄바꿈, "
        "[1] 같은 번호 표시는 그대로 두고, 고친 글 전체만 출력한다.\n\n"
        f"바꿀 단어: {', '.join(words)}\n\n"
        f"글:\n{answer}"
    )


def accept_repair(original: str, repaired: str, allowed: str) -> str:
    """The repaired answer if it only fixed words, else the original.

    수리한 답이 단어만 고쳤으면 그것을, 아니면 원래 답을 돌려준다.
    It must keep every source marker, stay about as long, and have fewer stray words.
    출처 표시를 모두 지키고, 길이가 비슷하고, 잘못 섞인 단어가 줄어야 한다.
    """
    repaired = repaired.strip()
    if not repaired or sorted(_MARKER.findall(repaired)) != sorted(_MARKER.findall(original)):
        return original
    if not _MIN_RATIO <= len(repaired) / max(len(original), 1) <= _MAX_RATIO:
        return original
    if len(stray_words(repaired, allowed)) >= len(stray_words(original, allowed)):
        return original
    return repaired
