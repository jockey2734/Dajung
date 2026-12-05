"""Measure other-name expansion against search and rerank (design §9.4, ADR-031).

다른 이름 확장을 검색·리랭크로 잰다 (설계 §9.4, ADR-031).
No answer model, no Anthropic call. Prints numbers only — question text, file names
and chunk text never leave this script. Per expanded question (search / rerank text):
A = question / question, B = search_query / search_query (first design),
C = search_query / question (live since the rerank fix). Per variant: top rerank
score, low (top below the threshold), hit / own (top chunks holding an added word /
a word the user typed) and new (documents not in A's top).
답변 모델·Anthropic 호출 없음. 수치만 출력한다 — 질문 원문·파일명·청크 본문은 이
스크립트 밖으로 나가지 않는다. 확장된 질문마다 (검색 / 리랭크 문장):
A = 질문 / 질문, B = search_query / search_query (첫 설계),
C = search_query / 질문 (리랭크 수정 후 실제).
변형마다: 1위 리랭크 점수, low(1위가 임계값 미만), hit / own(상위 청크 중 더한 단어 /
사용자가 쓴 단어가 든 수), new(A 상위에 없던 문서 수).
Run where Qdrant, Postgres and the models are (the api container):
Qdrant·Postgres·모델이 있는 곳(api 컨테이너)에서 실행:

    python scripts/kg_expand_check.py data/graph/expand_check.yaml
"""

from __future__ import annotations

import asyncio
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from api.app.core.config import settings
from api.app.graph.nodes.kg_expand import load_links
from api.app.ingest.terms import get_terms
from api.app.kg.expand import expand
from api.app.rag.embedder import Embedder
from api.app.rag.qdrant_store import hybrid_search
from api.app.rag.reranker import rerank


@dataclass(frozen=True)
class Run:
    docs: frozenset[str]
    top: float
    hits: int
    own: int


def _contains_any(candidate: dict[str, Any], words: tuple[str, ...]) -> bool:
    payload = candidate.get("payload", {})
    text = f"{payload.get('context_header', '')}\n{payload.get('text', '')}"
    return any(word in text for word in words)


def run(
    embedder: Embedder,
    search_text: str,
    rerank_text: str,
    added: tuple[str, ...],
    asked: tuple[str, ...],
) -> Run:
    vector = embedder.encode_query(search_text)
    # Owner view (no filter): this compares rankings, not permissions.
    # owner 시점(필터 없음): 권한이 아니라 순위를 비교한다.
    hits = hybrid_search(vector.dense, vector.sparse, None, settings.retrieve_limit)
    ranked = rerank(rerank_text, [{"payload": h.payload, "score": h.score} for h in hits])
    return Run(
        docs=frozenset(str(c["payload"].get("doc_id", "")) for c in ranked),
        top=float(ranked[0]["rerank_score"]) if ranked else 0.0,
        hits=sum(_contains_any(c, added) for c in ranked),
        own=sum(_contains_any(c, asked) for c in ranked),
    )


def _line(name: str, result: Run, base: Run) -> str:
    low = int(result.top < settings.rerank_threshold)
    new = len(result.docs - base.docs)
    counts = f"hit={result.hits} own={result.own} new={new}"
    return f"{name} top={result.top:.2f} low={low} {counts}"


def main() -> int:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("data/graph/expand_check.yaml")
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    questions = [str(q) for q in raw.get("questions", [])]
    links = asyncio.run(load_links())
    if links is None:
        print("graph empty — run `dajung graph load` first")
        return 1
    terms = get_terms()
    embedder = Embedder()
    names = {name for link in links for name in (link.word, link.of)}
    totals = {name: [0, 0, 0] for name in "ABC"}  # [low, hit, own]
    expanded = 0
    for index, question in enumerate(questions, start=1):
        expansion = expand(question, terms, links, settings.kg_expand_max_terms)
        search_query = expansion.search_query(question)
        if search_query is None:
            print(f"Q{index} added=0 — unchanged")
            continue
        expanded += 1
        added = expansion.terms
        asked = tuple(terms.find(question, names))
        results = {
            "A": run(embedder, question, question, added, asked),
            "B": run(embedder, search_query, search_query, added, asked),
            "C": run(embedder, search_query, question, added, asked),
        }
        for name, result in results.items():
            totals[name][0] += int(result.top < settings.rerank_threshold)
            totals[name][1] += result.hits
            totals[name][2] += result.own
        parts = " | ".join(_line(n, r, results["A"]) for n, r in results.items())
        print(f"Q{index} added={len(added)} notes={len(expansion.notes)} | {parts}")
    print(f"expanded {expanded}/{len(questions)}")
    for name, (low, hit, own) in totals.items():
        print(f"total {name} low={low} hit={hit} own={own}")
    (b_low, b_hit, _), (c_low, c_hit, _) = totals["B"], totals["C"]
    if c_low < b_low or c_hit > b_hit:
        print("verdict: rerank with the original question (C)")
    else:
        print("verdict: rerank with search_query (B, design)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
