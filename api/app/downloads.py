"""Original files for 집행부: shared-file paths, browsing, thumbnails and the log (ADR-042).

집행부용 원본 파일: 공유 파일 경로 검사, 폴더 보기, 미리 보기 그림, 내려받기 기록 (ADR-042).

운하 2026-12-25 reversed the 2026-12-13 "originals never leave the server" choice for
집행부 and up: "Staffs are insider, not outsider." Two ways out exist:
- an indexed document, by the same rule as its preview (routes/files.py);
- a shared file, one by one picked by the owner or 회장 (pictures, hwp forms, the logo).
Every download is recorded; owner and 회장 read the record.
운하가 2026-12-25에 2026-12-13의 "원본은 서버 밖으로 나가지 않는다"를 집행부 이상에게는
뒤집었다: "Staffs are insider, not outsider." 나가는 길은 둘이다:
- 색인된 문서: 미리 보기와 같은 규칙으로 (routes/files.py);
- 공유 파일: owner나 회장이 하나씩 고른 파일 (그림, 한글 서식, 로고).
내려받을 때마다 기록하고, 기록은 owner와 회장이 본다.
"""

from __future__ import annotations

import io
import uuid
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.config import settings
from api.app.db.models import FileDownload
from api.app.ingest.metadata import CsvRow, csv_row_for, curated_dir, load_csv_index

# File kinds a person may share: documents, Hangul office files and pictures. Databases,
# archives, videos and the app's own yaml/csv stay out.
# 공유할 수 있는 형식: 문서, 한컴 오피스 파일, 그림. DB·압축·영상·앱 자체 yaml/csv는 뺀다.
SHAREABLE_EXTENSIONS = frozenset(
    {
        ".pdf",
        ".docx",
        ".xlsx",
        ".pptx",
        ".hwp",
        ".hwpx",
        ".cell",
        ".txt",
        ".png",
        ".jpg",
        ".jpeg",
        ".jfif",
        ".gif",
        ".webp",
    }
)
# Raster pictures get a small server-made thumbnail; never SVG (it can carry script).
# 래스터 그림만 서버에서 만든 작은 미리 보기를 준다. SVG는 스크립트를 담을 수 있어 제외.
THUMBNAIL_EXTENSIONS = frozenset({".png", ".jpg", ".jpeg", ".jfif", ".gif", ".webp"})
THUMBNAIL_MAX_PX = 320
# The large preview of a shared picture (운하 2027-01-01): enough for a full screen.
# 공유한 그림의 큰 미리 보기 (운하 2027-01-01): 화면 하나를 채울 만큼.
PREVIEW_MAX_PX = 1600
# Refuse decoding absurdly large pictures (decompression bombs).
# 터무니없이 큰 그림은 풀지 않는다 (압축 폭탄).
THUMBNAIL_MAX_PIXELS = 60_000_000
# Incident originals stay closed at any depth, like ingest rule 1 (ADR-013).
# 사건사고 원문은 어느 깊이에 있든 닫는다. ingest 규칙 1과 같다 (ADR-013).
INCIDENT_FOLDER = "사건사고"
# The file list's `비고` tag for originals that still hold personal data.
# 개인정보가 그대로 든 원본에 붙는 파일 목록 `비고` 태그.
PERSONAL_DATA_TAG = "PII-정제필요"


class ShareError(Exception):
    """A path that may not be shared; the message is shown to the admin.

    공유할 수 없는 경로. 메시지는 관리 화면에 그대로 보인다.
    """


@dataclass
class BrowseFile:
    name: str
    path: str
    size: int
    category: str = ""
    tags: list[str] = field(default_factory=list)


@dataclass
class BrowseResult:
    path: str
    folders: list[str]
    files: list[BrowseFile]


def _data_root() -> Path:
    return settings.data_dir.resolve()


def _blocked_dirs() -> list[Path]:
    """Folders nobody may share from: chat uploads, notes, the graph lists and the archive.

    아무도 공유할 수 없는 폴더: 채팅 첨부, 정리 노트, 문서 그래프 목록, 아카이브.
    """
    return [
        settings.upload_dir.resolve(),
        curated_dir().resolve(),
        settings.kg_seeds_path.parent.resolve(),
        settings.archive_dir.resolve(),
    ]


def is_closed(path: Path) -> bool:
    """True for a resolved path no original may leave from.

    어떤 원본도 나갈 수 없는 경로면 True (resolve된 경로를 받는다).
    Outside data_dir, hidden parts (.trash and the like), any 사건사고 folder,
    chat uploads, curated notes and the graph lists are closed.
    data_dir 밖, 숨은 폴더(.trash 등), 모든 사건사고 폴더, 채팅 첨부, 정리 노트,
    문서 그래프 목록은 닫혀 있다.
    """
    root = _data_root()
    try:
        relative = path.relative_to(root)
    except ValueError:
        return True
    if any(part.startswith(".") or part == INCIDENT_FOLDER for part in relative.parts):
        return True
    for blocked in _blocked_dirs():
        if blocked == root:
            continue
        if path == blocked or blocked in path.parents:
            return True
    return False


def _clean_relative(raw: str) -> PurePosixPath:
    """Parse a user-sent relative path; refuse anything that could climb out.

    사용자가 보낸 상대 경로를 읽는다. 밖으로 나갈 수 있는 것은 거절한다.
    """
    if "\x00" in raw or "\\" in raw:
        raise ShareError("안전하지 않은 경로입니다.")
    relative = PurePosixPath(raw.strip().strip("/"))
    if relative.is_absolute() or any(part in ("..", "") for part in relative.parts):
        raise ShareError("안전하지 않은 경로입니다.")
    return relative


def _resolve_inside(relative: PurePosixPath) -> Path:
    root = _data_root()
    target = (root / relative.as_posix()).resolve() if relative.parts else root
    try:
        target.relative_to(root)
    except ValueError as exc:
        raise ShareError("안전하지 않은 경로입니다.") from exc
    return target


def relative_key(path: Path) -> str:
    """The data_dir-relative POSIX key stored in shared_files.path.

    shared_files.path에 저장하는 data_dir 기준 POSIX 키.
    """
    return path.resolve().relative_to(_data_root()).as_posix()


def shareable_file(raw: str) -> Path:
    """Validate a path the admin wants to share and return the real file.

    관리자가 공유하려는 경로를 검사하고 실제 파일을 돌려준다.
    """
    relative = _clean_relative(raw)
    if not relative.parts:
        raise ShareError("파일을 골라 주세요.")
    unresolved = _data_root() / relative.as_posix()
    if unresolved.is_symlink():
        raise ShareError("안전하지 않은 경로입니다.")
    target = _resolve_inside(relative)
    if is_closed(target):
        raise ShareError("이 폴더의 파일은 공유할 수 없습니다.")
    if not target.is_file():
        raise ShareError("파일을 찾을 수 없습니다.")
    if target.suffix.lower() not in SHAREABLE_EXTENSIONS:
        raise ShareError("공유할 수 없는 파일 형식입니다.")
    return target


def stored_file(key: str) -> Path | None:
    """The file behind a stored shared_files.path, or None if it is gone or now blocked.

    저장된 shared_files.path의 파일. 없어졌거나 이제 막힌 경로면 None.
    """
    try:
        return shareable_file(key)
    except ShareError:
        return None


def _tags_for(row: CsvRow | None) -> list[str]:
    """The `비고` tags of the file list, e.g. `PII-정제필요`, as shown in the picker.

    파일 목록 `비고` 태그(예: `PII-정제필요`). 여기서는 보여 주기만 한다.
    """
    note = row.note if row is not None else ""
    return [tag.strip() for tag in note.split(";") if tag.strip()]


def has_personal_data(row: CsvRow | None) -> bool:
    """True for a file tagged as holding personal data: only 회장 may share it.

    개인정보 태그가 붙은 파일이면 True. 회장만 공유할 수 있다 (운하 2027-01-01).
    """
    return PERSONAL_DATA_TAG in _tags_for(row)


def president_only(path: Path) -> bool:
    """has_personal_data for a file on disk, looked up in the file list.

    디스크의 파일을 파일 목록에서 찾아 has_personal_data로 본다.
    """
    return has_personal_data(
        csv_row_for(load_csv_index(settings.csv_path), path, settings.data_dir)
    )


def browse(raw: str) -> BrowseResult:
    """One folder under data_dir for the admin picker: subfolders and shareable files.

    관리 화면 선택기용 data_dir 아래 폴더 하나: 하위 폴더와 공유할 수 있는 파일.
    File names, the file list's category (e.g. 회원/…) and `비고` tags are shown as
    they are, so the person picking can tell a roster from a form; only the owner
    and 회장 reach this.
    파일 이름, 파일 목록의 카테고리(예: 회원/…)와 `비고` 태그를 그대로 보여 줘서
    고르는 사람이 명단과 서식을 구별하게 한다. owner와 회장만 여기에 닿는다.
    """
    relative = _clean_relative(raw)
    folder = _resolve_inside(relative)
    if folder != _data_root() and is_closed(folder):
        raise ShareError("이 폴더는 볼 수 없습니다.")
    if not folder.is_dir():
        raise ShareError("폴더를 찾을 수 없습니다.")
    index = load_csv_index(settings.csv_path)
    folders: list[str] = []
    files: list[BrowseFile] = []
    for entry in sorted(folder.iterdir(), key=lambda p: p.name):
        if entry.is_symlink() or is_closed(entry.resolve()):
            continue
        if entry.is_dir():
            folders.append(entry.name)
        elif entry.is_file() and entry.suffix.lower() in SHAREABLE_EXTENSIONS:
            row = csv_row_for(index, entry, settings.data_dir)
            files.append(
                BrowseFile(
                    name=entry.name,
                    path=relative_key(entry),
                    size=entry.stat().st_size,
                    category=row.category if row is not None else "",
                    tags=_tags_for(row),
                )
            )
    shown = relative.as_posix() if relative.parts else ""
    return BrowseResult(path=shown, folders=folders, files=files)


def thumbnail(path: Path, max_px: int = THUMBNAIL_MAX_PX) -> tuple[bytes, str]:
    """A picture shrunk to max_px: PNG when it has transparency, else JPEG.

    max_px까지 줄인 그림. 투명한 부분이 있으면 PNG, 아니면 JPEG.
    """
    from PIL import Image, ImageOps

    with Image.open(path) as opened:
        width, height = opened.size
        if width * height > THUMBNAIL_MAX_PIXELS:
            raise ShareError("그림이 너무 커서 미리 볼 수 없습니다.")
        image = ImageOps.exif_transpose(opened)
        image.thumbnail((max_px, max_px))
        out = io.BytesIO()
        if image.mode in ("RGBA", "LA") or "transparency" in image.info:
            image.convert("RGBA").save(out, format="PNG", optimize=True)
            return out.getvalue(), "image/png"
        image.convert("RGB").save(out, format="JPEG", quality=80)
        return out.getvalue(), "image/jpeg"


async def record_download(
    session: AsyncSession, user_id: uuid.UUID, kind: str, ref: str, file_name: str
) -> None:
    """Write one download row before the file is sent.

    파일을 보내기 전에 내려받기 한 줄을 남긴다.
    """
    session.add(FileDownload(user_id=user_id, kind=kind, ref=ref, file_name=file_name))
    await session.commit()
