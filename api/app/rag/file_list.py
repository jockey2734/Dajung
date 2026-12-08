"""Answer "which files are there" questions from file metadata (plan J).

'어떤 파일이 있나' 질문에 파일 메타데이터로 답한다 (계획 J).

"이전에 작성됐던 예산안 파일들 뭐가뭐가 있어" got "no material": search found the
budget files, but no chunk text answers "which files", so the reranker scored it
0.062 (live 2026-12-06), and five chunks could not list nine files anyway. The
metadata already says which files there are (doc_type, category, file name, semester),
as the files page shows, so the list is read from there. Only questions with a file
word followed by a listing word and a known topic come here; anything else, and any
topic with no files, goes on to search.
"이전에 작성됐던 예산안 파일들 뭐가뭐가 있어"는 '자료 없음'이 나왔다. 검색은 예산
파일을 찾았지만 '어떤 파일'에 답하는 청크 본문이 없어 리랭커가 0.062를 줬고 (2026-12-06
실측), 청크 5개로는 파일 9개를 다 나열할 수도 없었다. 어떤 파일이 있는지는 메타데이터
(doc_type·분류·파일 이름·학기)에 이미 있고 파일 화면도 그것을 보여 준다. 그래서 목록은
거기서 읽는다. 파일 단어 + 목록 단어 + 아는 주제가 있는 질문만 여기로 오고, 그 밖의
질문과 파일이 없는 주제는 검색으로 넘어간다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Any

from api.app.core.config import settings
from api.app.core.roles import MEMBER
from api.app.rag.qdrant_store import build_permission_filter, get_client

_FILE = r"(?:파일|자료|문서|양식)"
# A file word right before a listing word ("파일들 뭐가 있어", "자료 있어?", "문서는 몇
# 개"), or "어떤 (…) 문서". "회비 관련 자료 알려줘" and "문서에 … 돼 있어?" stay content
# questions.
# 파일 단어 바로 뒤의 목록 단어("파일들 뭐가 있어", "자료 있어?", "문서는 몇 개") 또는
# "어떤 (…) 문서". "회비 관련 자료 알려줘", "문서에 … 돼 있어?"는 내용 질문으로 남는다.
_LIST_QUESTION = re.compile(
    rf"{_FILE}\s*들?\s*(?:이|은|는|가|을|를)?\s*"
    r"(?:뭐|무엇|어떤\s*(?:게|것|거)|목록|리스트|몇\s*개|종류|있)"
    rf"|어떤\s*(?:\S+\s+)?{_FILE}"
)
_SEMESTER = re.compile(r"^(\d{4})(?:-(\d))?$")
_PAGE = 256
_FIELDS = [
    "doc_id",
    "source_file",
    "doc_type",
    "category",
    "semester",
    "restricted",
    "allowed_users",
]


@dataclass(frozen=True)
class _Topic:
    """Words that name a kind of file, and how a file shows it is that kind.

    파일 종류를 가리키는 단어와, 파일이 그 종류임을 보여 주는 방식.
    """

    asked: re.Pattern[str]
    doc_types: frozenset[str] = field(default_factory=frozenset)
    categories: tuple[str, ...] = ()
    names: re.Pattern[str] | None = None

    def covers(self, doc: dict[str, Any]) -> bool:
        if doc.get("doc_type") in self.doc_types:
            return True
        category = str(doc.get("category") or "")
        if any(category.startswith(prefix) for prefix in self.categories):
            return True
        return bool(self.names and self.names.search(file_name(doc)))


def _topic(
    asked: str, doc_types: tuple[str, ...] = (), categories: tuple[str, ...] = (), names: str = ""
) -> _Topic:
    return _Topic(
        re.compile(asked),
        frozenset(doc_types),
        categories,
        re.compile(names) if names else None,
    )


# Categories are the ingest CSV's 대분류/소분류 (ingest/metadata.py); a file also counts
# when its name says so, since 35 files have no category (live 2026-12-07).
# 분류는 ingest CSV의 대분류/소분류다 (ingest/metadata.py). 분류 없는 파일이 35개라
# (2026-12-07 실측) 파일 이름에 그 단어가 있어도 해당 종류로 센다.
_TOPICS = (
    _topic(
        "예산|결산|장부|회계|재정|지출|영수증|증빙", ("budget",), ("재정/",), "예산|결산|장부|회계"
    ),
    _topic("회의록|회의", ("minutes",), ("운영/회의록",), "회의"),
    _topic("인수인계", ("handover",), ("운영/인수인계",), "인수인계"),
    _topic("OT|오리엔테이션", (), ("운영/OT",), "OT|오리엔테이션"),
    _topic("회칙", (), ("운영/회칙",), "회칙"),
    _topic("규칙|규정", ("operation_rule",), ("운영/동방-규칙",), "규칙|규정"),
    _topic("체크리스트", ("checklist",), ("운영/체크리스트",), "체크리스트"),
    _topic("지원금|보조금", (), ("행정/지원금",), "지원금|보조금"),
    _topic("재등록", (), ("행정/재등록",), "재등록"),
    _topic("세미나", (), ("지식/세미나",), "세미나"),
    _topic("커피", ("coffee_knowledge",), ("지식/세미나-커피",), "커피"),
    _topic("부스", (), ("홍보/부스",), "부스"),
    _topic("활동\\s*보고|보고서", (), ("운영/활동보고",), "보고"),
    _topic("활동\\s*계획|계획서|일정", (), ("운영/활동계획",), "계획|일정"),
    _topic("차동연|연합", (), ("교류/연합",), "차동연|연합"),
    _topic("기구|용품|도구", ("equipment",), ("지식/기구",), "기구|용품"),
    _topic("MT|엠티", (), (), "MT|엠티"),
)


def file_name(doc: dict[str, Any]) -> str:
    return PurePosixPath(str(doc.get("source_file") or "")).name


def is_file_list_question(question: str) -> bool:
    return bool(_LIST_QUESTION.search(question))


def _asked_topics(question: str) -> list[tuple[str, _Topic]]:
    found = []
    for topic in _TOPICS:
        match = topic.asked.search(question)
        if match:
            found.append((match.start(), match.group(0), topic))
    return [(word, topic) for _, word, topic in sorted(found, key=lambda item: item[0])]


def _newest_first(doc: dict[str, Any]) -> tuple[int, int, int]:
    # "2025-1" before the year-only "2025" before "2024-2"; no semester goes last.
    # "2025-1" → 연도만 "2025" → "2024-2" 순. 학기 없는 파일은 맨 뒤.
    match = _SEMESTER.match(str(doc.get("semester") or ""))
    if not match:
        return (1, 0, 0)
    return (0, -int(match.group(1)), -int(match.group(2) or 0))


def matching_files(
    question: str, docs: list[dict[str, Any]]
) -> tuple[str, list[dict[str, Any]]] | None:
    """(topic label, matching files newest first) for a file-list question, else None.

    파일 목록 질문이면 (주제 이름, 최신순 파일), 아니면 None.
    """
    if not is_file_list_question(question):
        return None
    asked = _asked_topics(question)
    if not asked:
        return None
    files = [doc for doc in docs if any(topic.covers(doc) for _, topic in asked)]
    if not files:
        return None
    label = "·".join(dict.fromkeys(word for word, _ in asked))
    return label, sorted(files, key=_newest_first)


def _visible(doc: dict[str, Any], user: dict[str, str]) -> bool:
    # Same rule as the permission node, after the store's filter.
    # 저장소 필터 뒤에 권한 노드와 같은 규칙으로 한 번 더.
    if user.get("role") == MEMBER:
        return False
    if user.get("role") == "owner":
        return True
    return not doc.get("restricted") or user.get("id") in (doc.get("allowed_users") or [])


def _scan_docs(user: dict[str, str]) -> list[dict[str, Any]]:
    """One entry per document the user may see, read with the search permission filter.

    사용자가 볼 수 있는 문서당 한 항목. 검색과 같은 권한 필터로 읽는다.
    """
    client = get_client()
    if not client.collection_exists(settings.collection):
        return []
    docs: dict[str, dict[str, Any]] = {}
    offset = None
    while True:
        points, offset = client.scroll(
            collection_name=settings.collection,
            scroll_filter=build_permission_filter(user),
            limit=_PAGE,
            offset=offset,
            with_payload=_FIELDS,
            with_vectors=False,
        )
        for point in points:
            payload = point.payload or {}
            doc_id = str(payload.get("doc_id") or "")
            if doc_id and doc_id not in docs:
                docs[doc_id] = {key: payload.get(key) for key in _FIELDS}
        if offset is None:
            break
    return list(docs.values())


def files_for(question: str, user: dict[str, str]) -> tuple[str, list[dict[str, Any]]] | None:
    """Files the user may see that a file-list question asks for, or None.

    파일 목록 질문이 찾는, 사용자가 볼 수 있는 파일. 아니면 None.
    The store is read only for a file-list question with a known topic.
    저장소는 아는 주제가 있는 파일 목록 질문일 때만 읽는다.
    """
    if not is_file_list_question(question) or not _asked_topics(question):
        return None
    docs = [doc for doc in _scan_docs(user) if _visible(doc, user)]
    return matching_files(question, docs)


def file_list_answer(
    label: str, files: list[dict[str, Any]], limit: int
) -> tuple[str, list[dict[str, Any]]]:
    """The listed answer and one source per listed file, numbered as cited.

    나열한 답과, 인용 번호 순서대로 파일당 출처 하나.
    """
    shown = files[:limit]
    lines = [f"{label} 관련 파일은 {len(files)}개입니다. 최근 학기부터 적었습니다.", ""]
    for number, doc in enumerate(shown, start=1):
        semester = doc.get("semester") or "학기 미상"
        lines.append(f"{number}. {file_name(doc)} ({semester}) [{number}]")
    if len(files) > limit:
        lines += ["", f"나머지 {len(files) - limit}개는 '파일' 화면에서 볼 수 있습니다."]
    sources = [
        {
            "payload": {
                "doc_id": doc.get("doc_id"),
                "source_file": doc.get("source_file") or "",
                "doc_type": doc.get("doc_type"),
                "category": doc.get("category") or "",
                "semester": doc.get("semester"),
                "locator": "",
                "text": "",
            },
            "rerank_score": None,
        }
        for doc in shown
    ]
    return "\n".join(lines), sources
