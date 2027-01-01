"""Glossary phrases that bias the recognizer towards club words (ADR-046).

인식기를 동아리 낱말 쪽으로 기울이는 용어 구절 (ADR-046).
Sources: the club term list (prompts/terms.yaml: standard terms and keep-list terms,
the same words the document graph lists) plus prompts/stt_phrases.yaml for names that
only speech needs (tea, coffee and tool names people say aloud). Korean only: the
English pack gets no phrases.
출처: 동아리 용어 사전(prompts/terms.yaml의 표준어·keep 목록, 문서 그래프가 쓰는 낱말)과
음성에만 필요한 이름(말로 하는 차·커피·도구 이름)을 적는 prompts/stt_phrases.yaml. 한국어에만
준다. 영어 팩에는 구절을 주지 않는다.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import yaml

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.ingest.terms import get_terms

log = get_logger(__name__)

STT_PHRASES_FILE = "stt_phrases.yaml"


def _extra_phrases(path: Path) -> list[str]:
    """`phrases:` from prompts/stt_phrases.yaml; a missing file gives none, a bad one raises.

    prompts/stt_phrases.yaml의 `phrases:`. 파일이 없으면 빈 목록, 잘못되면 예외.
    """
    if not path.exists():
        return []
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        raise ValueError(f"invalid phrase list {path}: {exc}") from exc
    items = raw.get("phrases") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        raise ValueError(f"invalid phrase list {path}: needs a `phrases:` list")
    return [str(item).strip() for item in items if str(item).strip()]


def build_phrases(words: list[str], max_count: int, max_chars: int) -> list[str]:
    """Distinct phrases in order, each at most `max_chars` long, at most `max_count` of them.

    순서를 지킨 중복 없는 구절. 하나에 `max_chars`자, 모두 `max_count`개까지.
    Longer words are dropped rather than cut: half a name biases towards the wrong word.
    긴 낱말은 자르지 않고 뺀다: 이름의 반쪽은 엉뚱한 낱말 쪽으로 기울인다.
    """
    seen: set[str] = set()
    out: list[str] = []
    for word in words:
        word = word.strip()
        if not word or word in seen or len(word) > max_chars:
            continue
        seen.add(word)
        out.append(word)
        if len(out) == max_count:
            break
    return out


@lru_cache(maxsize=1)
def korean_phrases() -> tuple[str, ...]:
    """The Korean phrase list, read once per process.

    한국어 구절 목록. 프로세스마다 한 번 읽는다.
    """
    extra = _extra_phrases(settings.prompts_dir / STT_PHRASES_FILE)
    terms = sorted(get_terms().words())
    phrases = build_phrases(
        [*extra, *terms], settings.stt_max_phrases, settings.stt_max_phrase_chars
    )
    log.info("stt phrases loaded", count=len(phrases))
    return tuple(phrases)


def phrases_for(lang: str) -> list[str]:
    """Phrases to send with a recording in `lang`.

    `lang` 녹음과 함께 보낼 구절.
    """
    return list(korean_phrases()) if lang == "ko" else []
