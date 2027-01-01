"""Permission regression suite — CI gate (CLAUDE.md §5.2, Dajung.md §9).

권한 회귀 테스트 — CI 게이트 (CLAUDE.md §5.2, Dajung.md §9).
Red here must block any merge to main.
여기가 빨간불이면 main 머지를 차단해야 한다.
"""

from __future__ import annotations

import sys
import types
from typing import Any

import pytest
from qdrant_client.models import FieldCondition, Filter, MatchAny, MatchValue

from api.app.graph.nodes.permission import permission_node
from api.app.graph.state import State
from api.app.rag import file_list
from api.app.rag.member_scope import member_filter
from api.app.rag.qdrant_store import build_permission_filter

# ── layer 1: Qdrant filter ──────────────────────────────────────────────────


def test_owner_filter_is_none(fake_user_owner: dict[str, str]) -> None:
    # Owner must bypass filtering entirely.
    # owner는 필터링을 완전히 우회해야 한다.
    assert build_permission_filter(fake_user_owner) is None


def test_staff_filter_shape(fake_user_staff: dict[str, str]) -> None:
    flt = build_permission_filter(fake_user_staff)
    assert flt is not None
    assert flt.must is None and flt.must_not is None
    should = flt.should
    assert isinstance(should, list) and len(should) == 3

    open_cond, whitelist_cond, role_cond = should
    assert isinstance(open_cond, FieldCondition)
    assert open_cond.key == "restricted"
    assert isinstance(open_cond.match, MatchValue) and open_cond.match.value is False

    assert isinstance(whitelist_cond, FieldCondition)
    assert whitelist_cond.key == "allowed_users"
    assert isinstance(whitelist_cond.match, MatchAny)
    assert whitelist_cond.match.any == [fake_user_staff["id"]]

    # The role allow-list (ADR-037): staff only matches docs that list "staff".
    # 역할 허용 목록 (ADR-037): staff는 "staff"를 적은 문서에만 맞는다.
    assert isinstance(role_cond, FieldCondition)
    assert role_cond.key == "allowed_roles"
    assert isinstance(role_cond.match, MatchAny)
    assert role_cond.match.any == ["staff"]


def test_missing_role_treated_as_non_owner() -> None:
    # A malformed user dict must fail closed, never open.
    # 잘못된 user dict는 항상 닫는 쪽으로 처리되어야 한다.
    flt = build_permission_filter({"id": "user-x", "email": "x@test.local"})
    assert flt is not None
    # No role → no role-based way in.
    # 역할이 없으면 역할로 들어오는 길도 없다.
    assert all(getattr(c, "key", None) != "allowed_roles" for c in flt.should or [])


# ── layer 2: in-process node ────────────────────────────────────────────────


def _run_node(user: dict[str, str], candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    state: State = {"query": "q", "user": user, "candidates": candidates}
    return permission_node(state)["candidates"]


def test_staff_cannot_see_restricted(
    fake_user_staff: dict[str, str], fake_chunks: list[dict[str, Any]]
) -> None:
    result = _run_node(fake_user_staff, fake_chunks)
    for c in result:
        payload = c["payload"]
        assert (not payload["restricted"]) or fake_user_staff["id"] in payload["allowed_users"]
    # chunks 2 (restricted, empty whitelist) and 4 (whitelisted to someone else)
    # must be gone; whitelisted chunk 3 must survive.
    # 2번(제한·화이트리스트 없음)·4번(타인 화이트리스트)은 제거, 3번(본인 화이트리스트)은 생존.
    doc_ids = {c["payload"]["doc_id"] for c in result}
    assert doc_ids == {"doc-0", "doc-1", "doc-3", "doc-5"}


def test_whitelisted_staff_sees_allowed_chunk(
    fake_user_staff: dict[str, str], fake_chunks: list[dict[str, Any]]
) -> None:
    result = _run_node(fake_user_staff, fake_chunks)
    assert any(c["payload"]["doc_id"] == "doc-3" for c in result)


def test_owner_can_access_restricted(
    fake_user_owner: dict[str, str], fake_chunks: list[dict[str, Any]]
) -> None:
    result = _run_node(fake_user_owner, fake_chunks)
    assert len(result) == len(fake_chunks)


def test_empty_candidates_safe(fake_user_staff: dict[str, str]) -> None:
    assert _run_node(fake_user_staff, []) == []


def test_other_staff_not_leaked_by_whitelist(fake_chunks: list[dict[str, Any]]) -> None:
    # A different staff user must not inherit user-staff-1's whitelist entry.
    # 다른 staff가 user-staff-1의 화이트리스트를 물려받으면 안 된다.
    other = {"id": "user-staff-2", "email": "other@test.local", "role": "staff"}
    doc_ids = {c["payload"]["doc_id"] for c in _run_node(other, fake_chunks)}
    assert doc_ids == {"doc-0", "doc-1", "doc-5"}


def test_search_words_never_change_the_permission_filter(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    # kg_expand changes only the search text (design §9.3); the filter stays the user's.
    # kg_expand는 검색 문장만 바꾼다 (설계 §9.3). 필터는 사용자 것 그대로다.
    from api.app.graph.nodes import retrieve_knowledge as knowledge_mod

    class _Vector:
        dense = [1.0]
        sparse: dict[int, float] = {}

    class _Embedder:
        def encode_query(self, query: str) -> _Vector:
            return _Vector()

    module = types.ModuleType("api.app.rag.embedder")
    module.Embedder = _Embedder  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "api.app.rag.embedder", module)
    filters: list[Filter | None] = []

    def capture(
        dense: list[float], sparse: dict[int, float], flt: Filter | None, limit: int
    ) -> list[Any]:
        filters.append(flt)
        return []

    monkeypatch.setattr(knowledge_mod, "hybrid_search", capture)
    knowledge_mod.retrieve_knowledge(
        {"query": "q", "search_query": "q\n관련 용어: 가상부", "user": fake_user_staff}
    )
    assert filters == [build_permission_filter(fake_user_staff)]


def test_file_list_scans_with_the_users_permission_filter(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    # "Which files" answers come from file metadata, not search (plan J); the scan
    # must use the same filter as search, and the list re-checks each file.
    # '어떤 파일' 답은 검색이 아니라 파일 메타데이터에서 온다 (계획 J). 스캔은 검색과
    # 같은 필터를 쓰고, 목록은 파일마다 다시 확인한다.
    from api.app.rag import file_list as file_list_mod

    filters: list[Filter | None] = []

    class _Client:
        def collection_exists(self, name: str) -> bool:
            return True

        def scroll(self, **kwargs: Any) -> tuple[list[Any], None]:
            filters.append(kwargs.get("scroll_filter"))
            return [], None

    monkeypatch.setattr(file_list_mod, "get_client", lambda: _Client())
    assert file_list_mod.files_for("예산 파일 뭐 있어?", fake_user_staff) is None
    assert filters == [build_permission_filter(fake_user_staff)]


# --- normal members see curated tea/coffee/equipment notes only (ADR-034 amendment) ---
# --- 일반 부원은 차·커피·도구 정리 노트만 본다 (ADR-034 개정) ---

_MEMBER = {"id": "member-1", "role": "member"}


def _member_payload(**extra: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "doc_id": "d",
        "curated": True,
        "restricted": False,
        "allowed_users": [],
        "doc_type": "tea_knowledge",
        "sensitivity": "low",
    }
    return {**base, **extra}


def test_member_filter_is_curated_open_tea_coffee_equipment() -> None:
    flt = build_permission_filter(_MEMBER)
    assert flt == member_filter()
    assert flt is not None and flt.should is None
    assert FieldCondition(key="curated", match=MatchValue(value=True)) in (flt.must or [])
    assert FieldCondition(key="restricted", match=MatchValue(value=False)) in (flt.must or [])
    assert FieldCondition(key="sensitivity", match=MatchValue(value="high")) in (flt.must_not or [])
    types = FieldCondition(
        key="doc_type",
        match=MatchAny(any=["tea_knowledge", "coffee_knowledge", "equipment", "club_basics"]),
    )
    assert types in (flt.must or [])


def test_member_node_keeps_only_curated_tea_coffee_equipment() -> None:
    keep = [
        _member_payload(doc_id="tea"),
        _member_payload(doc_id="coffee", doc_type="coffee_knowledge"),
        _member_payload(doc_id="tools", doc_type="equipment"),
        _member_payload(doc_id="basics", doc_type="club_basics"),
    ]
    drop = [
        # The full history note (past presidents, events) stays staff-only (2026-12-12).
        # 전체 연혁 노트(역대 회장·사건)는 집행부만 본다 (2026-12-12).
        _member_payload(doc_id="history", doc_type="misc"),
        _member_payload(doc_id="raw-basics", doc_type="club_basics", curated=False),
        _member_payload(doc_id="handover", doc_type="handover"),
        _member_payload(doc_id="budget", doc_type="budget"),
        _member_payload(doc_id="rules", doc_type="operation_rule"),
        _member_payload(doc_id="raw", curated=False),
        _member_payload(doc_id="no-flag", curated=None),
        _member_payload(doc_id="restricted", restricted=True, allowed_users=["member-1"]),
        _member_payload(doc_id="sensitive", sensitivity="high"),
    ]
    chunks = [{"payload": p, "score": 0.9} for p in keep + drop]
    kept = _run_node(_MEMBER, chunks)
    assert [c["payload"]["doc_id"] for c in kept] == ["tea", "coffee", "tools", "basics"]


def test_member_gets_no_raw_files(fake_chunks: list[dict[str, Any]]) -> None:
    # The shared fixture holds raw (non-curated) chunks only.
    # 공용 픽스처는 원자료(비정리) 청크뿐이다.
    assert _run_node(_MEMBER, fake_chunks) == []


def test_member_file_list_shows_nothing() -> None:
    open_doc = {"restricted": False, "allowed_users": []}
    whitelisted = {"restricted": True, "allowed_users": ["member-1"]}
    assert file_list._visible(open_doc, _MEMBER) is False
    assert file_list._visible(whitelisted, _MEMBER) is False


# ── rosters: owner and president only (ADR-037) ─────────────────────────────


def _roster(doc_id: str) -> dict[str, Any]:
    return {
        "payload": {
            "doc_id": doc_id,
            "restricted": True,
            "allowed_users": [],
            "allowed_roles": ["president"],
        }
    }


def test_roster_reaches_president_only() -> None:
    # 재등록 서류 list ~130 members' names and departments (운하 2026-12-09).
    # 재등록 서류에는 부원 약 130명의 이름·학과가 있다 (운하 2026-12-09).
    roster = [_roster("roster")]
    president = {"id": "user-pres", "email": "p@test.local", "role": "president"}
    staff = {"id": "user-staff-9", "email": "s@test.local", "role": "staff"}
    owner = {"id": "user-owner-9", "email": "o@test.local", "role": "owner"}
    no_role = {"id": "user-x", "email": "x@test.local"}
    assert [c["payload"]["doc_id"] for c in _run_node(president, roster)] == ["roster"]
    assert [c["payload"]["doc_id"] for c in _run_node(owner, roster)] == ["roster"]
    assert _run_node(staff, roster) == []
    assert _run_node(no_role, roster) == []


def test_roster_never_reaches_members() -> None:
    member = {"id": "member-1", "email": "m@test.local", "role": "member"}
    assert _run_node(member, [_roster("roster")]) == []


def test_file_list_hides_rosters_from_staff() -> None:
    roster = {"restricted": True, "allowed_users": [], "allowed_roles": ["president"]}
    assert file_list._visible(roster, {"id": "s", "role": "staff"}) is False
    assert file_list._visible(roster, {"id": "p", "role": "president"}) is True
    assert file_list._visible(roster, {"id": "o", "role": "owner"}) is True


def test_minutes_reach_president_only() -> None:
    # 회의록 are president only like the rosters (운하 2026-12-13, ADR-038).
    # 회의록도 재등록 서류처럼 회장만 (운하 2026-12-13, ADR-038).
    minutes = [_roster("minutes")]
    president = {"id": "user-pres", "email": "p@test.local", "role": "president"}
    staff = {"id": "user-staff-9", "email": "s@test.local", "role": "staff"}
    owner = {"id": "user-owner-9", "email": "o@test.local", "role": "owner"}
    member = {"id": "member-1", "email": "m@test.local", "role": "member"}
    assert [c["payload"]["doc_id"] for c in _run_node(president, minutes)] == ["minutes"]
    assert [c["payload"]["doc_id"] for c in _run_node(owner, minutes)] == ["minutes"]
    assert _run_node(staff, minutes) == []
    assert _run_node(member, minutes) == []


# --- 자료 preview panel: same filter as search, re-checked per chunk (2026-12-13) ---
# --- 자료 미리 보기: 검색과 같은 필터, 청크마다 재확인 (2026-12-13) ---


class _PreviewClient:
    """Fake store: returns the given chunks for content reads, metadata for the head read.

    가짜 저장소: 본문 읽기엔 주어진 청크, 머리 읽기엔 메타데이터를 돌려준다.
    """

    def __init__(self, chunks: list[dict[str, Any]], exists: bool = True) -> None:
        self.chunks = chunks
        self.exists = exists
        self.filters: list[Any] = []
        self.fields: list[Any] = []

    def collection_exists(self, name: str) -> bool:
        return True

    def scroll(self, **kwargs: Any) -> tuple[list[Any], None]:
        self.filters.append(kwargs.get("scroll_filter"))
        self.fields.append(kwargs.get("with_payload"))
        if kwargs.get("limit") == 1:
            head = {"source_file": "명부.xlsx", "doc_type": "admin_doc", "restricted": True}
            return ([type("P", (), {"payload": head})()] if self.exists else []), None
        return [type("P", (), {"payload": c})() for c in self.chunks], None


def _preview_chunk(**extra: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "doc_id": "doc-1",
        "source_file": "명부.xlsx",
        "doc_type": "admin_doc",
        "restricted": False,
        "allowed_users": [],
        "chunk_index": 0,
        "text": "가상 본문",
        "context_header": "[문서: 명부.xlsx | sheet:1 | 분류: 회원/명단-명부]\n[맥락: 가상 설명]",
    }
    return {**base, **extra}


def test_preview_reads_with_the_search_permission_filter(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    fake = _PreviewClient([_preview_chunk()])
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    preview = file_preview.load_preview("doc-1", fake_user_staff)
    assert preview is not None and preview["chunks"][0]["text"] == "가상 본문"
    content_filter = fake.filters[0]
    assert build_permission_filter(fake_user_staff) in content_filter.must


def test_preview_drops_restricted_text_even_if_the_store_leaks_it(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    leaked = _preview_chunk(restricted=True, allowed_users=["someone-else"])
    fake = _PreviewClient([leaked])
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    preview = file_preview.load_preview("doc-1", fake_user_staff)
    assert preview is not None
    assert preview["locked"] is True
    assert preview["chunks"] == [] and preview["description"] is None
    # The locked lookup reads metadata only, never text or the description.
    # 잠김 확인은 메타데이터만 읽고 본문·설명은 읽지 않는다.
    assert "text" not in fake.fields[-1] and "context_header" not in fake.fields[-1]
    assert "doc_overview" not in fake.fields[-1]


def test_preview_locked_file_gives_no_overview_or_chunk_sentence(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    # The overview and the chunk sentences are written from the content, so a file the
    # viewer may not read gives neither (운하 2027-01-01).
    # 요약과 조각 문장은 내용으로 쓴 글이라, 읽을 수 없는 파일에서는 둘 다 나가지 않는다
    # (운하 2027-01-01).
    from api.app.rag import file_preview

    leaked = _preview_chunk(
        restricted=True, allowed_roles=["president"], doc_overview="가상 문서 요약."
    )
    fake = _PreviewClient([leaked])
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    preview = file_preview.load_preview("doc-1", fake_user_staff)
    assert preview is not None and preview["locked"] is True
    assert preview["description"] is None and preview["chunks"] == []
    assert "가상" not in str(preview)


def test_preview_owner_reads_restricted(
    monkeypatch: pytest.MonkeyPatch, fake_user_owner: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    fake = _PreviewClient([_preview_chunk(restricted=True)])
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    preview = file_preview.load_preview("doc-1", fake_user_owner)
    assert preview is not None and preview["locked"] is False
    assert preview["description"] == "가상 설명"


def test_preview_never_serves_members(monkeypatch: pytest.MonkeyPatch) -> None:
    from api.app.rag import file_preview

    fake = _PreviewClient([_preview_chunk(curated=True, doc_type="tea_knowledge")])
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    preview = file_preview.load_preview("doc-1", {"id": "m", "role": "member"})
    assert preview is not None and preview["locked"] is True and preview["chunks"] == []


def test_preview_roster_stays_locked_for_staff(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    roster = _preview_chunk(restricted=True, allowed_roles=["president"])
    fake = _PreviewClient([roster])
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    assert file_preview.load_preview("doc-1", fake_user_staff)["locked"] is True  # type: ignore[index]
    president = {"id": "p", "role": "president"}
    assert file_preview.load_preview("doc-1", president)["locked"] is False  # type: ignore[index]


# --- 집행부 original download: the preview's rule, nothing looser (ADR-042, 2026-12-25) ---
# --- 집행부 원본 내려받기: 미리 보기 규칙 그대로, 더 느슨하지 않게 (ADR-042, 2026-12-25) ---


class _AccessClient:
    """Fake store for the download check: hands back the given chunk, records the read.

    내려받기 확인용 가짜 저장소: 주어진 청크를 돌려주고 읽기를 기록한다.
    """

    def __init__(self, chunk: dict[str, Any] | None) -> None:
        self.chunk = chunk
        self.filters: list[Any] = []
        self.fields: list[Any] = []

    def collection_exists(self, name: str) -> bool:
        return True

    def scroll(self, **kwargs: Any) -> tuple[list[Any], None]:
        self.filters.append(kwargs.get("scroll_filter"))
        self.fields.append(kwargs.get("with_payload"))
        if self.chunk is None:
            return [], None
        return [type("P", (), {"payload": self.chunk})()], None


def test_download_access_reads_with_the_search_permission_filter(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    fake = _AccessClient(_preview_chunk())
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    access = file_preview.load_access("doc-1", fake_user_staff)
    assert access == {"source_file": "명부.xlsx", "curated": False}
    assert build_permission_filter(fake_user_staff) in fake.filters[0].must
    # The check reads access fields only, never text or the description.
    # 확인은 접근 필드만 읽고 본문·설명은 읽지 않는다.
    assert "text" not in fake.fields[0] and "context_header" not in fake.fields[0]


def test_download_access_refuses_what_the_preview_would_lock(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    leaked = _preview_chunk(restricted=True, allowed_users=["someone-else"])
    roster = _preview_chunk(restricted=True, allowed_roles=["president"])
    other_doc = _preview_chunk(doc_id="doc-2")
    for chunk in (leaked, roster, other_doc, None):
        monkeypatch.setattr(file_preview, "get_client", lambda c=chunk: _AccessClient(c))
        assert file_preview.load_access("doc-1", fake_user_staff) is None, chunk
    member = {"id": "m", "role": "member"}
    monkeypatch.setattr(file_preview, "get_client", lambda: _AccessClient(_preview_chunk()))
    assert file_preview.load_access("doc-1", member) is None


def test_download_access_follows_role_grants(
    monkeypatch: pytest.MonkeyPatch, fake_user_owner: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    roster = _preview_chunk(restricted=True, allowed_roles=["president"])
    monkeypatch.setattr(file_preview, "get_client", lambda: _AccessClient(roster))
    president = {"id": "p", "role": "president"}
    assert file_preview.load_access("doc-1", president) is not None
    assert file_preview.load_access("doc-1", fake_user_owner) is not None


def test_preview_unknown_doc_is_none(
    monkeypatch: pytest.MonkeyPatch, fake_user_staff: dict[str, str]
) -> None:
    from api.app.rag import file_preview

    fake = _PreviewClient([], exists=False)
    monkeypatch.setattr(file_preview, "get_client", lambda: fake)
    assert file_preview.load_preview("doc-1", fake_user_staff) is None
