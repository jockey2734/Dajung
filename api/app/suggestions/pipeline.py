"""Turn a week of inputs into note suggestions (note-suggestions design §3).

한 주의 재료를 노트 제안으로 만든다 (노트 제안 설계 §3).
Gaps need no model: questions the club material could not answer, merged by
meaning. Facts come from one local qwen call per turn, are matched to the closest
curated note, deduplicated and capped. This module only builds the list; storing
it is the job's work (design §10, PR 2).
빈칸은 모델이 필요 없다: 동아리 자료로 답하지 못한 질문을 뜻으로 묶는다. 사실은
턴마다 로컬 qwen 호출 한 번으로 뽑아, 가장 가까운 정리 노트에 붙이고, 중복을 거르고
개수를 자른다. 이 모듈은 목록만 만든다 — 저장은 잡이 한다 (설계 §10, PR 2).
"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal, Protocol

from qdrant_client.models import FieldCondition, Filter, MatchValue
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.config import settings
from api.app.db.models import StaffSemester, User
from api.app.suggestions.collect import SourceKind, Turn, collect_turns
from api.app.suggestions.extract import Fact, extract_facts


class _Encoder(Protocol):
    def __call__(self, text: str) -> list[float]: ...


@dataclass(frozen=True)
class NoteMatch:
    doc_id: str
    title: str
    score: float


Matcher = Callable[[list[float]], NoteMatch | None]


@dataclass
class Suggestion:
    kind: Literal["fact", "gap"]
    text: str
    source_kind: SourceKind
    answer_ids: list[uuid.UUID] = field(default_factory=list)
    topic: str = ""
    count: int = 1
    target: NoteMatch | None = None

    @property
    def text_hash(self) -> str:
        normalized = "".join(self.text.split()).lower()
        return hashlib.sha256(f"{self.kind}:{normalized}".encode()).hexdigest()


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    norm = (sum(x * x for x in a) ** 0.5) * (sum(y * y for y in b) ** 0.5)
    return dot / norm if norm else 0.0


def qdrant_matcher(dense: list[float]) -> NoteMatch | None:
    """Closest curated note by dense cosine, if close enough.

    dense 코사인으로 가장 가까운 정리 노트 — 충분히 가까울 때만.
    """
    from api.app.rag.qdrant_store import get_client

    points = (
        get_client()
        .query_points(
            collection_name=settings.collection,
            query=dense,
            using="dense",
            query_filter=Filter(must=[FieldCondition(key="curated", match=MatchValue(value=True))]),
            limit=1,
            with_payload=True,
        )
        .points
    )
    if not points or points[0].score < settings.suggestions_match_min_score:
        return None
    payload = points[0].payload or {}
    title = str(payload.get("source_file") or "").removesuffix(".md").replace("_", " ")
    return NoteMatch(str(payload.get("doc_id") or ""), title, float(points[0].score))


def embedder_encoder() -> _Encoder:
    from api.app.rag.embedder import Embedder

    embedder = Embedder()
    return lambda text: embedder.encode_query(text).dense


async def load_names(session: AsyncSession) -> set[str]:
    """Account names, nicknames and roster names — never allowed in a suggestion.

    계정 이름·별명·명단 이름 — 제안에 들어가면 안 된다.
    """
    names: set[str] = set()
    for name, nickname in (await session.execute(select(User.name, User.nickname))).all():
        names.update(n.strip() for n in (name, nickname) if n and n.strip())
    names.update(
        n.strip()
        for n in (await session.execute(select(StaffSemester.member_name))).scalars()
        if n and n.strip()
    )
    return names


def group_gaps(turns: list[Turn], encode: _Encoder) -> list[Suggestion]:
    """Unanswered or 👎-reasoned questions, merged when they mean the same.

    답을 못 했거나 👎 이유가 달린 질문 — 뜻이 같으면 하나로 묶는다.
    """
    gaps: list[tuple[Suggestion, list[float]]] = []
    for turn in turns:
        if turn.source_kind not in ("no_evidence", "feedback"):
            continue
        vector = encode(turn.question)
        for gap, centre in gaps:
            if _cosine(vector, centre) >= settings.suggestions_gap_similarity:
                gap.count += 1
                gap.answer_ids.append(turn.answer_id)
                break
        else:
            gaps.append(
                (
                    Suggestion("gap", turn.question.strip(), turn.source_kind, [turn.answer_id]),
                    vector,
                )
            )
    return [gap for gap, _ in gaps]


async def build_suggestions(
    session: AsyncSession,
    *,
    since: datetime,
    consent_version: str | None,
    encode: _Encoder | None = None,
    match: Matcher = qdrant_matcher,
    extract: Callable[[Turn, set[str]], list[Fact]] = extract_facts,
    known_hashes: frozenset[str] = frozenset(),
) -> list[Suggestion]:
    """Gaps first (most asked first), then facts; at most suggestions_max_per_run.

    빈칸 먼저(많이 물은 순), 그다음 사실. 최대 suggestions_max_per_run개.
    known_hashes: open or rejected suggestions already stored — never made again.
    known_hashes: 이미 저장된 열린·거절된 제안 — 다시 만들지 않는다.
    """
    turns = await collect_turns(session, since=since, consent_version=consent_version)
    if not turns:
        return []
    names = await load_names(session)
    encode = encode or embedder_encoder()

    gaps = sorted(group_gaps(turns, encode), key=lambda gap: -gap.count)
    facts: list[Suggestion] = []
    for turn in turns:
        if turn.source_kind not in ("staff_chat", "feedback"):
            continue
        for fact in extract(turn, names):
            facts.append(
                Suggestion(
                    "fact",
                    fact.text,
                    turn.source_kind,
                    [turn.answer_id],
                    topic=fact.topic,
                    target=match(encode(fact.text)),
                )
            )

    seen = set(known_hashes)
    out: list[Suggestion] = []
    for suggestion in [*gaps, *facts]:
        if suggestion.text_hash in seen:
            continue
        seen.add(suggestion.text_hash)
        out.append(suggestion)
        if len(out) >= settings.suggestions_max_per_run:
            break
    return out
