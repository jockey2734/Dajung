"""Question → extra search words and term notes (ADR-031, design §9.1). No I/O.

질문 → 추가 검색어·용어 메모 (ADR-031, 설계 §9.1). 입출력 없음.
Nothing is ever rewritten: the words only widen the search text, and the notes tell
the answer model what a name meant. One step only — an other name of an other name
is not added. Spelling aliases (terms.yaml unify) are the same word, not a step.
어떤 단어도 바꾸지 않는다: 단어는 검색 문장만 넓히고, 메모는 답변 모델에 이름의 뜻을
알려 준다. 한 단계만 — 다른 이름의 다른 이름은 더하지 않는다. 철자 별칭(terms.yaml
unify)은 같은 단어라 단계로 세지 않는다.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from api.app.ingest.terms import Terms

_TERMS_LABEL = "관련 용어"
_BLOCK_HEADER = "## 용어 메모"
# Owner decision 2026-11-12: other names are never substituted anywhere.
# 운하 결정 2026-11-12: 다른 이름은 어디서도 바꿔 쓰지 않는다.
_BLOCK_RULE = "문서에 적힌 이름을 다른 이름으로 바꿔 쓰지 않는다."


def _text(value: Any) -> str | None:
    return None if value is None or value == "" else str(value)


def _period(start: str | None, end: str | None) -> str:
    if start and end:
        return f" ({start}~{end})"
    if start:
        return f" ({start}부터)"
    if end:
        return f" ({end}까지)"
    return ""


@dataclass(frozen=True)
class OtherNameLink:
    """One reviewed other-name edge as the search step sees it.

    검색 단계가 보는 검토된 다른 이름 엣지 하나.
    """

    word: str
    of: str
    relation: str
    start: str | None = None
    end: str | None = None
    note: str | None = None

    @classmethod
    def from_row(cls, word: str, of: str, attrs: dict[str, Any]) -> OtherNameLink:
        """Build from a graph row; attrs keys follow kg.build (relation, from, to, note).

        그래프 행에서 만든다. attrs 키는 kg.build를 따른다 (relation, from, to, note).
        """
        return cls(
            word=word,
            of=of,
            relation=str(attrs.get("relation", "parallel")),
            start=_text(attrs.get("from")),
            end=_text(attrs.get("to")),
            note=_text(attrs.get("note")),
        )

    def partner(self, name: str) -> str:
        """The other end of this edge as seen from name.

        name에서 본 이 엣지의 반대쪽 단어.
        """
        return self.of if name == self.word else self.word

    def describe(self) -> str:
        """The owner's note verbatim, else a particle-free sentence from relation and period.

        운하가 쓴 메모 그대로, 없으면 관계·기간으로 만든 조사 없는 문장.
        """
        if self.note:
            return self.note
        period = _period(self.start, self.end)
        if self.relation == "former":
            return f"{self.word}: {self.of}의 옛 이름{period}"
        return f"{self.word} · {self.of}: 함께 쓰이는 이름{period}"


@dataclass(frozen=True)
class Expansion:
    """Words to add to the search text and notes for the answer model.

    검색 문장에 더할 단어와 답변 모델에 줄 메모.
    """

    terms: tuple[str, ...] = ()
    notes: tuple[str, ...] = ()

    def search_query(self, query: str) -> str | None:
        """The query plus a related-words line, or None when nothing was added.

        질문에 관련 용어 줄을 붙인 문장. 더한 단어가 없으면 None.
        """
        if not self.terms:
            return None
        return f"{query}\n{_TERMS_LABEL}: {', '.join(self.terms)}"

    def block(self) -> str | None:
        """The finished term-note prompt block, or None without notes.

        완성된 용어 메모 프롬프트 블록. 메모가 없으면 None.
        """
        if not self.notes:
            return None
        return "\n".join([_BLOCK_HEADER, *(f"- {note}" for note in self.notes), _BLOCK_RULE])


def expand(
    question: str, terms: Terms, links: Sequence[OtherNameLink], max_terms: int
) -> Expansion:
    """Find listed words in the question and collect one-step related words and notes.

    질문에서 목록 단어를 찾아 한 단계 관련 단어와 메모를 모은다.
    """
    by_name: dict[str, list[OtherNameLink]] = {}
    for link in links:
        by_name.setdefault(link.word, []).append(link)
        by_name.setdefault(link.of, []).append(link)
    found = terms.find(question, by_name)
    present = set(found)
    added: list[str] = []
    notes: list[str] = []
    used: set[OtherNameLink] = set()

    def add(word: str) -> None:
        if word not in present and word not in added and len(added) < max_terms:
            added.append(word)

    for word in found:
        name = terms.standard(word)
        add(name)
        # Look up both the standard term and the word as typed (an alias may be listed).
        # 표준어와 질문에 쓴 단어 둘 다로 찾는다 (별칭이 목록에 있을 수 있다).
        for key in dict.fromkeys((name, word)):
            for link in by_name.get(key, []):
                if link in used:
                    continue
                used.add(link)
                add(link.partner(key))
                if len(notes) < max_terms:
                    notes.append(link.describe())
    return Expansion(tuple(added), tuple(notes))
