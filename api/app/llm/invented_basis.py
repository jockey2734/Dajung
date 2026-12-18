"""Authority the sources never named ("동아리 규약상"), taken out of local answers.

자료가 말한 적 없는 근거("동아리 규약상")를 로컬 답에서 뺀다.
qwen3.5:9b props answers up with a rule or recommendation the material does not hold:
"동아리 규약상 …", "운영진의 권장 기준인 …" (eval U6 2026-12-18: A-01, B-03, F-05;
never in the sources). A phrase counts only when its words,
spaces and particles aside, appear nowhere in the material, so "회칙상" stays when a
bylaw is among the sources. What goes (운하 2026-12-19: the phrase, not the sentence):
- "… 상", "… 에 따르면", "… 에 따라", "… 으로는", "… 에서는": the phrase and its particle.
- "… 과/와/및": the phrase and the joining word.
- any other use (subject, object, "… 인"): taking the phrase out would leave a broken
  sentence, so that sentence goes.
qwen3.5:9b는 자료에 없는 규칙·권장을 근거로 댄다: "동아리 규약상 …", "운영진의 권장
기준인 …" (평가 U6 2026-12-18: A-01, B-03, F-05, 자료에 없음).
띄어쓰기·조사를 빼고 그 말이 자료 어디에도 없을 때만 해당하므로, 회칙이 자료에 있으면
"회칙상"은 남는다. 빼는 범위 (운하 2026-12-19: 문장이 아니라 구절):
- "… 상", "… 에 따르면", "… 에 따라", "… 으로는", "… 에서는": 구절과 조사.
- "… 과/와/및": 구절과 잇는 말.
- 그 밖(주어·목적어·"… 인"): 구절만 빼면 문장이 깨지므로 그 문장을 뺀다.
"""

from __future__ import annotations

import re

_AUTHORITY = (
    r"(?:(?:다정\s*)?(?:동아리|다정|우리)\s*(?:의\s*)?"
    r"(?:규약|규정|내규|방침|권장\s*기준|권장\s*사항)"
    r"|(?:(?:다정\s*)?동아리\s*)?(?:운영진|집행부)\s*(?:의\s*)?(?:권장|추천|방침|규정)"
    r"(?:\s*(?:기준|사항))?"
    r"|(?:규약|회칙|규정)(?=상))"
)
_ADVERB = r"(?:상|에\s*따르면|에\s*따라|으로는|에서는)"
_JOIN = r"(?:과|와|\s*및)"
_PHRASE = re.compile(rf"(?P<core>{_AUTHORITY})(?P<adverb>{_ADVERB},?\s*)?(?P<join>{_JOIN}\s+)?")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
_SPACE = re.compile(r"\s+")


def _compact(text: str) -> str:
    return _SPACE.sub("", text)


def _core_key(core: str) -> str:
    # "운영진의 권장 기준" → "운영진권장기준": spaces and the possessive aside.
    # "운영진의 권장 기준" → "운영진권장기준": 띄어쓰기와 소유격은 빼고 본다.
    return _compact(core).replace("의", "")


def _supported(core: str, material: str) -> bool:
    key = _core_key(core)
    bare = key.replace("다정", "").replace("동아리", "")
    return key in material or bare in material


def _clean_line(line: str, material: str) -> tuple[str, int]:
    sentences = _SENTENCE_END.split(line)
    kept: list[str] = []
    dropped = 0
    for sentence in sentences:
        broken = False

        def _sub(match: re.Match[str]) -> str:
            nonlocal broken, dropped
            if _supported(match.group("core"), material):
                return match.group(0)
            dropped += 1
            if match.group("adverb") or match.group("join"):
                return ""
            broken = True
            return match.group(0)

        cleaned = _PHRASE.sub(_sub, sentence)
        if not broken:
            kept.append(cleaned)
    return " ".join(s for s in kept if s.strip()), dropped


def drop_invented_basis(answer: str, material: str) -> tuple[str, int]:
    """`answer` without authority phrases `material` never uses, and how many went.

    `material`이 쓰지 않은 근거 구절을 뺀 `answer`와 뺀 개수.
    `material` is what the model was given to answer from (sources and question), not
    the system prompt, whose own rules mention 규약.
    `material`은 모델이 답할 때 받은 것(자료와 질문)이다. 규칙 문구에 규약이 나오는
    system 프롬프트는 넣지 않는다.
    """
    if not _PHRASE.search(answer):
        return answer, 0
    compact = _compact(material).replace("의", "")
    lines: list[str] = []
    total = 0
    for line in answer.split("\n"):
        cleaned, dropped = _clean_line(line, compact)
        total += dropped
        if dropped and not cleaned.strip(" -*#"):
            continue
        lines.append(cleaned if dropped else line)
    return "\n".join(lines), total
