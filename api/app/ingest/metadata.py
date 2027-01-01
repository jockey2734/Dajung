"""Payload metadata: CSV mapping, semester inference, frontmatter (Dajung.md §8.5).

payload 메타데이터: CSV 매핑, 학기 추론, frontmatter (Dajung.md §8.5).
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import yaml

from api.app.core.clock import KST
from api.app.core.config import settings
from api.app.ingest.chunker import Chunk

# CSV `대분류/소분류` leaf → (doc_type, restricted, sensitivity) — ~/Data_prep.md §F-3
# (two-level scheme, 2026-09-14; the CSV no longer carries the old flat names).
# 2026-07-07 policy: executives-only tool — rosters/chat logs are OPEN.
# Only past incidents are withheld, and those never enter the index (ADR-013).
# sensitivity=high stays on PII rows for the future log-masking policy.
# CSV `대분류/소분류` 잎 → (doc_type, restricted, sensitivity) — ~/Data_prep.md §F-3
# (2단계 체계, 2026-09-14 — CSV에 옛 평면 이름은 더 이상 없다).
# 2026-07-07 정책: 운영진 전용 도구 — 명단·채팅기록 공개. 차단은 사건사고뿐이며
# 그건 인덱스에 아예 안 들어간다(ADR-013). sensitivity=high는 로그 마스킹용 유지.
CATEGORY_MAP: dict[str, tuple[str, bool, str]] = {
    # 교류 leaves are all admin_doc so the handover route finds them — §F-7 files that
    # material under handover knowledge docs (webapp-spec S31 correction 3).
    # 교류 잎은 전부 admin_doc — 인수인계 경로에서 잡혀야 한다. §F-7이 이 자료를
    # 인수인계 지식 문서로 보낸다 (webapp-spec S31 정정 3).
    "지식/세미나-동양차": ("tea_knowledge", False, "low"),
    "지식/세미나-서양차": ("tea_knowledge", False, "low"),
    "지식/세미나-커피": ("coffee_knowledge", False, "low"),
    "지식/다도-다례": ("tea_knowledge", False, "low"),
    "지식/구매처": ("coffee_knowledge", False, "low"),
    "지식/기구-용품": ("equipment", False, "low"),
    "운영/회의록": ("minutes", False, "low"),
    "운영/인수인계": ("handover", False, "medium"),
    "운영/OT-오리엔테이션": ("handover", False, "medium"),
    "운영/운영노하우": ("handover", False, "medium"),
    "운영/회칙": ("operation_rule", False, "low"),
    "운영/동방-규칙": ("operation_rule", False, "low"),
    "운영/활동계획-일정": ("misc", False, "low"),
    "운영/활동보고": ("misc", False, "low"),
    "운영/체크리스트": ("checklist", False, "low"),
    "행정/재등록": ("admin_doc", False, "low"),
    "행정/지원금-보조금": ("admin_doc", False, "low"),
    "행정/동연-대외제출": ("admin_doc", False, "low"),
    "행정/가이드-공지": ("admin_doc", False, "low"),
    "행정/시설-출입": ("admin_doc", False, "low"),
    "재정/예산안": ("budget", False, "low"),
    "재정/장부-결산": ("budget", False, "low"),
    "재정/영수증-증빙": ("budget", False, "low"),
    "홍보/부스": ("misc", False, "low"),
    "홍보/온라인-에타": ("misc", False, "low"),
    "홍보/브랜딩-로고": ("misc", False, "low"),
    "교류/연합-차동연": ("admin_doc", False, "low"),
    "교류/주점-공동행사": ("admin_doc", False, "low"),
    "교류/제휴-제안": ("admin_doc", False, "low"),
    "교류/홈커밍-OB": ("admin_doc", False, "low"),
    "회원/명단-명부": ("misc", False, "high"),
    "회원/신청서-응답": ("misc", False, "high"),
    "회원/회비": ("misc", False, "high"),
    "기록/활동사진": ("misc", False, "low"),
    "기록/채팅기록": ("misc", False, "high"),
}

# `대분류` fallback for a leaf the map doesn't know yet (Data_prep.md §F-8 item 2).
# Member and record groups default to high sensitivity — the conservative side.
# 맵에 아직 없는 잎을 위한 `대분류` 폴백 (Data_prep.md §F-8 항목 2).
# 회원·기록 대분류는 보수적으로 sensitivity=high가 기본이다.
_PARENT_FALLBACK: dict[str, tuple[str, bool, str]] = {
    "지식": ("tea_knowledge", False, "low"),
    "운영": ("misc", False, "low"),
    "행정": ("admin_doc", False, "low"),
    "재정": ("budget", False, "low"),
    "홍보": ("misc", False, "low"),
    "교류": ("admin_doc", False, "low"),
    "회원": ("misc", False, "high"),
    "기록": ("misc", False, "high"),
}
_DEFAULT_META: tuple[str, bool, str] = ("misc", False, "low")

# Curated-knowledge folder → doc_type (Dajung.md §10.2).
# 큐레이션 지식 폴더 → doc_type (Dajung.md §10.2).
_FRONTMATTER_DOC_TYPES = {
    "handover",
    "tea_knowledge",
    "coffee_knowledge",
    "equipment",
    "checklist",
    "operation_rule",
    "minutes",
    "budget",
    "admin_doc",
    "misc",
    # The one short club-basics note members may read (ADR-034 amendment 2026-12-12).
    # 일반 부원도 읽는 짧은 동아리 기본 정보 노트 (ADR-034 개정 2026-12-12).
    "club_basics",
    # Generated roster note: staff and up read it; members do not (ADR-041).
    # 생성 운영진 명단 노트: 집행부 이상이 읽고 부원은 못 본다 (ADR-041).
    "staff_roster",
}

# CSV 학기: a full semester or a year only — the archive often knows the year but
# not the half (운하 decision 2026-09-29, webapp-spec S31 correction 1).
# CSV 학기: 학기 전체 또는 연도만 — 아카이브는 연도만 알고 학기는 모르는 경우가
# 많다 (운하 결정 2026-09-29, webapp-spec S31 정정 1).
_SEM_LABEL = re.compile(r"^20\d{2}(?:-[12])?$")
_SEM_FULL = re.compile(r"20(\d{2})-([12])")
_SEM_SHORT = re.compile(r"(?<!\d)(2[3-6])-([12])(?!\d)")
_SEM_DOT = re.compile(r"(?<!\d)(2[3-6])\.(0[1-9]|1[0-2])")
# "이상학_24년", "고동현_21년": a two-digit year with 년 gives the year only.
# "이상학_24년", "고동현_21년": 두 자리 연도 + 년이면 연도만 안다.
_SEM_YEAR = re.compile(r"(?<!\d)(1[7-9]|2[0-9])년")

# Registration forms (재등록 서류) list every member's name and department, so
# only the owner and the president may search them (운하 2026-12-09, ADR-037).
# 재등록 서류에는 부원 전원의 이름·학과가 있어 owner와 회장만 검색한다
# (운하 2026-12-09, ADR-037).
ROSTER_MARK = "재등록"
ROSTER_ROLES = ("president",)

# Meeting minutes are president only as well; summary notes made from them stay
# open (운하 2026-12-13, ADR-038).
# 회의록도 회장만 본다. 회의록으로 만든 정리 노트는 그대로 열려 있다
# (운하 2026-12-13, ADR-038).
MINUTES_CATEGORY = "운영/회의록"
MINUTES_ROLES = ("president",)

# The one part of the archive search may read: `minutes/<학기>/<id>/search/<제목>.md`,
# written when minutes are confirmed (minutes/final.py).
# 검색이 읽어도 되는 아카이브의 한 곳: `minutes/<학기>/<id>/search/<제목>.md`. 회의록을
# 확정할 때 쓴다 (minutes/final.py).
_FINAL_MINUTES = re.compile(r"minutes/\d{4}-[12]/([0-9a-f]{32})/search/[^/]+\.md")


def final_minutes_id(path: Path, archive: Path | None = None) -> str | None:
    """The meeting a confirmed search copy belongs to; None for any other file.

    확정한 검색용 사본이 속한 회의. 다른 파일이면 None.
    """
    root = (archive or settings.archive_dir).resolve()
    try:
        relative = path.resolve().relative_to(root).as_posix()
    except ValueError:
        return None
    match = _FINAL_MINUTES.fullmatch(relative)
    return match[1] if match else None


@dataclass
class CsvRow:
    category: str
    folder: str
    modified: str
    semester: str = ""
    # Raw `비고` column: ';'-separated tags such as `PII-정제필요` (Data_prep.md §F-4).
    # `비고` 열 원문: `PII-정제필요` 같은 ';' 구분 태그 (Data_prep.md §F-4).
    note: str = ""


def category_meta(category: str) -> tuple[str, bool, str]:
    """Map a CSV category to (doc_type, restricted, sensitivity): leaf, then 대분류.

    CSV 카테고리를 (doc_type, restricted, sensitivity)로 매핑한다: 잎 → 대분류 순.
    """
    if category in CATEGORY_MAP:
        return CATEGORY_MAP[category]
    parent = category.split("/", 1)[0]
    return _PARENT_FALLBACK.get(parent, _DEFAULT_META)


def csv_key(relative_path: str) -> str:
    """Normalize a data-root-relative path to the CSV index key (forward slashes).

    data 루트 기준 상대경로를 CSV 인덱스 키(슬래시 구분)로 정규화한다.
    """
    return relative_path.replace("\\", "/").removeprefix("./")


def load_csv_index(csv_path: Path) -> dict[str, CsvRow]:
    """Load the file-inventory CSV keyed by its `상대경로` column.

    파일 목록 CSV를 `상대경로` 열 키로 로드한다.
    Filenames are not unique across the archive once it grows, so the path under
    `data/` is the only safe key (Data_prep.md §F-8 item 1).
    아카이브가 커지면 파일명은 유일하지 않으므로 `data/` 아래 경로만이 안전한 키다
    (Data_prep.md §F-8 항목 1).
    """
    import polars as pl

    if not csv_path.exists():
        return {}
    df = pl.read_csv(csv_path)
    index: dict[str, CsvRow] = {}
    for row in df.iter_rows(named=True):
        relative = str(row.get("상대경로") or row["파일명"])
        index[csv_key(relative)] = CsvRow(
            category=str(row.get("카테고리") or ""),
            folder=str(row.get("폴더") or ""),
            modified=str(row.get("수정일시") or ""),
            semester=str(row.get("학기") or ""),
            note=str(row.get("비고") or ""),
        )
    return index


def csv_row_for(index: dict[str, CsvRow], path: Path, data_dir: Path) -> CsvRow | None:
    """Find a file's CSV row by its path under data_dir; None when outside it.

    data_dir 아래 경로로 파일의 CSV 행을 찾는다. data_dir 밖이면 None.
    """
    try:
        relative = path.resolve().relative_to(data_dir.resolve())
    except ValueError:
        return None
    return index.get(csv_key(relative.as_posix()))


def infer_semester(filename: str, csv_semester: str = "") -> str | None:
    """Return 'YYYY-N' or 'YYYY': the CSV `학기` column first, then filename patterns.

    'YYYY-N' 또는 'YYYY'를 반환한다: CSV `학기` 열 우선, 다음 파일명 패턴.
    A year-only CSV value is kept as is — the half is unknowable for those rows.
    연도만 있는 CSV 값은 그대로 둔다 — 그 행들은 학기 구분을 알 수 없다.
    The modified timestamp is never used — the whole archive was copied to the
    server in 2026, so mtime says nothing about the material (Data_prep.md §F-4).
    수정일시는 쓰지 않는다 — 아카이브 전체가 2026년에 서버로 복사돼 mtime은
    자료 시점과 무관하다 (Data_prep.md §F-4).
    """
    if _SEM_LABEL.match(csv_semester):
        return csv_semester
    m = _SEM_FULL.search(filename)
    if m:
        return f"20{m.group(1)}-{m.group(2)}"
    m = _SEM_SHORT.search(filename)
    if m:
        return f"20{m.group(1)}-{m.group(2)}"
    m = _SEM_DOT.search(filename)
    if m:
        month = int(m.group(2))
        return f"20{m.group(1)}-{1 if month <= 6 else 2}"
    m = _SEM_YEAR.search(filename)
    if m:
        return f"20{m.group(1)}"
    return None


def parse_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    """Split YAML frontmatter from a curated markdown body.

    큐레이션 마크다운에서 YAML frontmatter와 본문을 분리한다.
    """
    if not text.startswith("---"):
        return {}, text
    parts = text.split("---", 2)
    if len(parts) < 3:
        return {}, text
    try:
        meta = yaml.safe_load(parts[1]) or {}
    except yaml.YAMLError:
        return {}, text
    if not isinstance(meta, dict):
        return {}, text
    return meta, parts[2].lstrip("\n")


def doc_id_for(source_path: str) -> str:
    """Deterministic doc id — same path always maps to the same uuid.

    결정적 doc id — 같은 경로는 항상 같은 uuid.
    """
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, source_path))


# The 정보 page's generated file (ADR-035): the top authority among curated notes.
# 정보 페이지가 만드는 파일 (ADR-035): 정리 자료 가운데 최우선.
CURRENT_INFO_FILENAME = "현재_정보.md"
# The roster note generated from staff_semesters (운하 2026-12-21, ADR-041).
# 관리자 명단(staff_semesters)에서 만드는 운영진 명단 노트 (운하 2026-12-21, ADR-041).
ROSTER_DOC_FILENAME = "운영진_명단.md"


def curated_dir() -> Path:
    """Hand-curated notes live here (knowledge-curation.md); 현재_정보.md too.

    손으로 정리한 노트가 있는 곳 (knowledge-curation.md). 현재_정보.md도 여기.
    """
    return settings.data_dir / "knowledge"


def is_curated(path: Path) -> bool:
    """True for a file under data/knowledge/: answers rank it above raw archive files.

    data/knowledge/ 아래 파일이면 True. 답변이 원자료보다 앞세운다.
    """
    try:
        path.resolve().relative_to(curated_dir().resolve())
    except ValueError:
        return False
    return True


def replaced_files(frontmatter: dict[str, Any]) -> list[str]:
    """Raw file names a curated note replaces (`replaces:`), for rag/reranker.

    정리 노트가 대신하는 원자료 파일 이름 목록(`replaces:`). rag/reranker가 쓴다.
    One name or a list; anything else counts as none, so a typo never breaks ingest.
    이름 하나나 목록을 받는다. 다른 값은 없는 것으로 봐서 오타가 인제스트를 막지 않는다.
    """
    value = frontmatter.get("replaces")
    names = [value] if isinstance(value, str) else value
    if not isinstance(names, list):
        return []
    return [
        unicodedata.normalize("NFC", name.strip())
        for name in names
        if isinstance(name, str) and name.strip()
    ]


def build_payload(
    path: Path,
    csv_row: CsvRow | None,
    chunk: Chunk,
    doc_hash: str,
    context_header: str = "",
    frontmatter: dict[str, Any] | None = None,
    roster: bool = False,
    doc_overview: str = "",
) -> dict[str, Any]:
    """Assemble the Qdrant payload for one chunk (system-design §4.3).

    청크 하나의 Qdrant payload를 조립한다 (system-design §4.3).
    roster: the whole document lists many 학번 or phones (core/pii.py), so it is
    president only whatever its file name says.
    roster: 문서 전체에 학번이나 전화번호가 많다 (core/pii.py). 파일 이름과 상관없이
    회장만 본다.
    doc_overview: the whole document's overview for the 자료 preview, the same on every
    chunk of the document; it is not embedded (운하 2027-01-01).
    doc_overview: 자료 미리 보기에 쓰는 문서 전체 요약. 한 문서의 모든 청크에 같은 값이
    들어가고 임베딩하지 않는다 (운하 2027-01-01).
    """
    category = csv_row.category if csv_row else ""
    doc_type, restricted, sensitivity = category_meta(category)

    payload: dict[str, Any] = {
        "doc_id": doc_id_for(str(path)),
        "source_file": path.name,
        "doc_type": doc_type,
        "category": category,
        "role": "general",
        "semester": infer_semester(path.name, csv_row.semester if csv_row else ""),
        "topic": None,
        "sensitivity": sensitivity,
        "requires_hitl": False,
        "chunk_index": chunk.chunk_index,
        "total_chunks": chunk.total_chunks,
        "locator": chunk.locator,
        # Never the CSV 수정일시: it is the 2026 server-copy time, and build_context
        # would show every archive chunk to the model as modified in 2026 (S31-4).
        # CSV 수정일시는 넣지 않는다: 2026 서버 복사 시각이라 build_context가 모든
        # 아카이브 청크를 2026년 수정본처럼 모델에 보여준다 (S31 정정 4).
        "last_modified": "",
        "restricted": restricted,
        "allowed_users": [],
        "allowed_roles": [],
        "tags": [],
        "text": chunk.text,
        "context_header": context_header,
        "doc_overview": doc_overview,
        "doc_hash": doc_hash,
        # Curated notes outrank raw files when sources disagree (curated-priority spec).
        # 자료끼리 다르면 정리 자료가 원자료보다 앞선다 (정리 자료 우선 설계).
        "curated": is_curated(path),
    }

    if (roster or ROSTER_MARK in path.name) and not payload["curated"]:
        payload["restricted"] = True
        payload["allowed_roles"] = list(ROSTER_ROLES)
    if category == MINUTES_CATEGORY and not payload["curated"]:
        payload["restricted"] = True
        payload["allowed_roles"] = list(MINUTES_ROLES)

    # Curated markdown overrides via frontmatter (Dajung.md §8.5).
    # 큐레이션 마크다운은 frontmatter로 덮어쓴다 (Dajung.md §8.5).
    if frontmatter:
        for key in ("role", "semester", "topic", "sensitivity", "requires_hitl"):
            if key in frontmatter:
                payload[key] = frontmatter[key]
        fm_type = frontmatter.get("doc_type")
        if fm_type in _FRONTMATTER_DOC_TYPES:
            payload["doc_type"] = fm_type
        if "restricted" in frontmatter:
            payload["restricted"] = bool(frontmatter["restricted"])
        if payload["curated"]:
            payload["replaces"] = replaced_files(frontmatter)

    # Minutes confirmed on the 회의록 page are for every 집행부 (운하 2027-01-02, ADR-048);
    # the president-only rule above is for the old files. They share the category, so a
    # question about 회의록 finds both.
    # 회의록 페이지에서 확정한 회의록은 집행부 모두가 본다 (운하 2027-01-02, ADR-048). 위의
    # 회장 전용 규칙은 옛 파일의 것이다. 분류는 같아서 회의록을 물으면 둘 다 찾는다.
    minutes_id = final_minutes_id(path)
    if minutes_id is not None:
        payload["category"] = MINUTES_CATEGORY
        payload["minutes_id"] = str(uuid.UUID(minutes_id))

    if payload.get("doc_type") == "staff_roster":
        _apply_roster_doc_metadata(payload, chunk, path)

    return payload


_ROSTER_SECTION = re.compile(r"^##\s*(\d{4})년\s*([12])학기", re.MULTILINE)


def _apply_roster_doc_metadata(payload: dict[str, Any], chunk: Chunk, path: Path) -> None:
    """Give each roster chunk the semester of its own heading and the file's date.

    명단 노트 청크마다 자기 절 제목의 학기를 붙이고, 파일 수정일을 날짜로 넣는다.
    The note holds several semesters in one file; without these the model saw
    "학기: 미상, 수정: 미상" and treated registered rows as unconfirmed.
    한 파일에 여러 학기가 있어 그대로 두면 모델이 "학기: 미상, 수정: 미상"으로 보고
    등록된 명단을 확정 자료로 읽지 않았다 (2026-12-21).
    """
    match = _ROSTER_SECTION.search(chunk.text)
    payload["semester"] = f"{match.group(1)}-{match.group(2)}" if match else None
    try:
        modified = datetime.fromtimestamp(path.stat().st_mtime, KST).strftime("%Y-%m-%d")
    except OSError:
        modified = ""
    payload["last_modified"] = modified
