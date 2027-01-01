"""Ingest exclusion rules (Dajung.md §8.6, ADR-013, webapp-spec S31).

인덱싱 제외 규칙 (Dajung.md §8.6, ADR-013, webapp-spec S31).
Pure function, no I/O — the pipeline passes the CSV category and note when known.
순수 함수, I/O 없음 — CSV 카테고리·비고는 파이프라인이 알 때 넘겨준다.
"""

from __future__ import annotations

from pathlib import Path

from api.app.ingest.metadata import final_minutes_id

# Image formats are excluded in MVP1; Vision captions are a PoC decision.
# 이미지 포맷은 MVP1에서 제외. Vision 캡션은 PoC 결정 사항.
_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".jfif", ".gif"}
# Two-level CSV leaves (Data_prep.md §F-3); the old flat names no longer occur.
# CSV 2단계 잎 (Data_prep.md §F-3). 옛 평면 이름은 더 이상 나오지 않는다.
_IMAGE_CATEGORIES = {"홍보/브랜딩-로고", "기록/활동사진"}
# Data_prep.md §F-3 "ingest 제외" groups and the §F-5 receipt-original ban (운하 2026-09-14).
# Data_prep.md §F-3 "ingest 제외" 대분류와 §F-5 영수증 원문 금지 (운하 2026-09-14).
_EXCLUDED_CATEGORY_PARENTS = ("회원/", "기록/")
_EXCLUDED_CATEGORIES = {"재정/영수증-증빙"}
# CSV `비고` tags that keep a file out until it is cleaned or deduplicated (§F-4/§F-5).
# 정제·중복 해소 전까지 파일을 빼는 CSV `비고` 태그 (§F-4/§F-5).
_EXCLUDED_NOTE_TAGS = {"PII-정제필요", "중복사본", "이미지-ingest제외", "원본hwp-파서미지원"}


# Files Windows writes into copied folders (lowercased names) — no content to index.
# 윈도우가 복사한 폴더에 만드는 파일 (소문자 이름) — 색인할 내용이 없다.
_SYSTEM_FILE_NAMES = {"thumbs.db", "desktop.ini"}


def _note_tags(note: str | None) -> set[str]:
    return {tag.strip() for tag in (note or "").split(";") if tag.strip()}


def _parts_below(path: Path, root: Path | None) -> tuple[str, ...]:
    """Path parts under the scan root; without a root, the path as given.

    스캔 루트 아래의 경로 조각. 루트가 없으면 주어진 경로 그대로.
    Folders above the root (e.g. a .claude/ worktree) must not count.
    루트 위의 폴더(예: .claude/ 워크트리)는 세지 않는다.
    """
    if root is None:
        return path.parts
    try:
        return path.resolve().relative_to(root.resolve()).parts
    except ValueError:
        return (path.name,)


def is_excluded(
    path: Path,
    csv_category: str | None = None,
    csv_note: str | None = None,
    root: Path | None = None,
    archive: Path | None = None,
) -> tuple[bool, str]:
    """Decide whether a file must be skipped by ingest.

    ingest가 이 파일을 건너뛰어야 하는지 판정한다.
    root is the data folder; hidden folders are only looked for below it.
    root는 데이터 폴더다. 숨김 폴더는 그 아래에서만 찾는다.
    archive is the 다정 archive, which live mounts inside the data folder.
    archive는 다정 아카이브다. 라이브에서는 데이터 폴더 안에 붙는다.
    Returns (excluded, reason); reason is one of "incident" | "tempfile" |
    "system_file" | "archive" | "image" | "csv_category" | "csv_note" | "trash" |
    "hidden" | "".
    (제외 여부, 사유)를 반환한다.
    """
    # Rule 1 — incident originals never enter the index (ADR-013).
    # 규칙 1 — 사건사고 원문은 인덱스에 절대 넣지 않는다 (ADR-013).
    if any(part == "사건사고" for part in path.parts):
        return True, "incident"

    # Rule 2 — editor lock/temp files.
    # 규칙 2 — 편집기 잠금·임시 파일.
    if path.name.startswith("~$") or path.suffix.lower() == ".tmp":
        return True, "tempfile"

    # Rule 2b — OS system files (thumbnail caches, folder settings).
    # 규칙 2b — OS 시스템 파일 (썸네일 캐시, 폴더 설정).
    if path.name.lower() in _SYSTEM_FILE_NAMES:
        return True, "system_file"

    # Rule 2c — the 다정 archive holds meeting memos only one semester's 집행부 may read and
    # files people made in chat (ADR-048). A whole-folder ingest must not make them searchable.
    # 규칙 2c — 다정 아카이브에는 그 학기 집행부만 보는 회의 메모와 채팅에서 만든 파일이
    # 있다 (ADR-048). 폴더째 인제스트해도 검색에 들어가면 안 된다.
    # Confirmed minutes are the exception: a copy written for search.
    # 확정한 회의록은 예외다: 검색에 쓰려고 만든 사본.
    if (
        archive is not None
        and path.resolve().is_relative_to(archive.resolve())
        and final_minutes_id(path, archive) is None
    ):
        return True, "archive"

    # Rule 3 — image extensions (MVP1 policy).
    # 규칙 3 — 이미지 확장자 (MVP1 정책).
    if path.suffix.lower() in _IMAGE_EXTS:
        return True, "image"

    # Rule 4 — CSV says it is branding/photo material.
    # 규칙 4 — CSV 분류가 브랜딩·사진 자료.
    if csv_category in _IMAGE_CATEGORIES:
        return True, "image"

    # Rule 5 — groups the inventory marks "do not ingest": rosters, chat logs, receipts.
    # 규칙 5 — 목록이 ingest 제외로 표시한 분류: 명단·채팅기록·영수증.
    if csv_category and (
        csv_category.startswith(_EXCLUDED_CATEGORY_PARENTS) or csv_category in _EXCLUDED_CATEGORIES
    ):
        return True, "csv_category"

    # Rule 6 — note tags: uncleaned PII, duplicate copies, images, unparseable HWP originals.
    # 규칙 6 — 비고 태그: 미정제 PII, 중복 사본, 이미지, 파서 미지원 HWP 원본.
    if _note_tags(csv_note) & _EXCLUDED_NOTE_TAGS:
        return True, "csv_note"

    # Rule 7 — recoverable deletions never re-enter the index.
    # 규칙 7 — 복구용 삭제 파일은 인덱스에 다시 들어가지 않는다.
    if ".trash" in path.parts:
        return True, "trash"

    # Rule 8 — hidden files, and any file inside a hidden folder (scratch copies like .bakeoff/).
    # 규칙 8 — 숨김 파일, 그리고 숨김 폴더 안의 모든 파일 (.bakeoff/ 같은 작업 사본).
    if any(part.startswith(".") and part != ".." for part in _parts_below(path, root)):
        return True, "hidden"

    return False, ""
