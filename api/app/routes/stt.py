"""Speech input routes (ADR-046): turn a short recording into text for the chat box.

음성 입력 라우트 (ADR-046): 짧은 녹음을 채팅 입력창에 넣을 글로 바꾼다.

GET  /stt  → whether this account can use voice input, and in which languages.
POST /stt  → multipart `audio` (16 kHz mono 16-bit WAV) + form `lang` (ko|en) → text.

The text goes back to the browser only: it fills the chat box and the person sends it
(or not). Nothing is stored — no audio, no text — and voice input does not count against
the daily question limit; only a sent question does. The log line has length, time and
language, never the words.
글은 브라우저로만 돌아가 입력창을 채우고, 보낼지는 사람이 정한다. 음성도 글도 저장하지
않으며, 음성 변환은 하루 질문 한도에 세지 않는다(보낸 질문만 센다). 로그에는 길이·시간·
언어만 적고 낱말은 적지 않는다.
"""

from __future__ import annotations

import time
import uuid
from datetime import datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, File, Form, UploadFile

from api.app.core.config import settings
from api.app.core.deps import CurrentUser
from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.core.roles import OWNER, is_executive
from api.app.schemas.stt import SttOut, SttStatusOut
from api.app.stt import client as stt_client
from api.app.stt.phrases import phrases_for

router = APIRouter(tags=["stt"])

log = get_logger(__name__)

SttLang = Literal["ko", "en"]
LANGUAGES: tuple[SttLang, ...] = ("ko", "en")

_KST = ZoneInfo("Asia/Seoul")
# Per-account conversions today, in this process: (account, KST date) → count. A restart
# clears it, which only ever gives a few extra conversions; nothing is stored (ADR-046).
# 이 프로세스에서 센 계정별 오늘 변환 수: (계정, KST 날짜) → 횟수. 재시작하면 지워지지만
# 그래 봐야 몇 번 더 쓰는 것뿐이다. 아무것도 저장하지 않는다 (ADR-046).
_used: dict[tuple[uuid.UUID, str], int] = {}


def _today() -> str:
    return datetime.now(_KST).date().isoformat()


def _may_use(role: str) -> bool:
    """Executives always; members only when the members switch is on (ADR-046, open).

    집행부는 늘, 일반 부원은 부원 스위치가 켜졌을 때만 (ADR-046, 미정).
    """
    return is_executive(role) or settings.stt_members


def _left_today(user_id: uuid.UUID, role: str) -> int | None:
    """Conversions left today (None = no limit: the limit is 0, or the owner).

    오늘 남은 변환 수 (None = 한도 없음: 한도가 0이거나 owner).
    """
    limit = settings.stt_daily_limit
    if limit <= 0 or role == OWNER:
        return None
    return max(0, limit - _used.get((user_id, _today()), 0))


def _count_one(user_id: uuid.UUID) -> None:
    today = _today()
    # Drop earlier days so the table never grows past one day of accounts.
    # 지난 날짜는 지워 표가 하루치 계정 수보다 커지지 않게 한다.
    for key in [k for k in _used if k[1] != today]:
        del _used[key]
    _used[(user_id, today)] = _used.get((user_id, today), 0) + 1


def _looks_like_wav(data: bytes) -> bool:
    return len(data) > 44 and data[0:4] == b"RIFF" and data[8:12] == b"WAVE"


@router.get("/stt")
async def stt_status(current: CurrentUser) -> SttStatusOut:
    available = settings.stt_enabled and _may_use(current.role)
    return SttStatusOut(
        enabled=available,
        languages=list(LANGUAGES) if available else [],
        max_seconds=settings.stt_max_seconds,
        left_today=_left_today(current.id, current.role) if available else None,
    )


@router.post("/stt")
async def speech_to_text(
    audio: Annotated[UploadFile, File()],
    lang: Annotated[SttLang, Form()],
    current: CurrentUser,
) -> SttOut:
    if not settings.stt_enabled:
        raise ApiError(404, "stt_disabled", "음성 입력은 아직 켜져 있지 않습니다.")
    if not _may_use(current.role):
        raise ApiError(403, "forbidden", "음성 입력은 집행부만 쓸 수 있습니다.")
    left = _left_today(current.id, current.role)
    if left == 0:
        raise ApiError(
            429,
            "stt_daily_limit",
            f"오늘 음성 입력 한도({settings.stt_daily_limit}회)를 다 썼습니다. 글로 입력해 주세요.",
        )

    # Read one byte past the limit, so an oversize upload is refused without reading it all.
    # 한도보다 1바이트만 더 읽어, 너무 큰 업로드는 다 읽지 않고 거절한다.
    data = await audio.read(settings.stt_max_bytes + 1)
    if len(data) > settings.stt_max_bytes:
        raise ApiError(
            400,
            "validation",
            f"녹음이 너무 깁니다. {settings.stt_max_seconds}초 안으로 말해 주세요.",
        )
    if not _looks_like_wav(data):
        raise ApiError(400, "validation", "녹음 파일 형식이 맞지 않습니다. 다시 녹음해 주세요.")

    started = time.perf_counter()
    try:
        transcript = await stt_client.transcribe(data, lang, phrases_for(lang))
    except stt_client.SttRejected as exc:
        log.warning("stt rejected audio", reason=str(exc), bytes=len(data))
        raise ApiError(400, "validation", "녹음을 읽지 못했습니다. 다시 녹음해 주세요.") from exc
    except stt_client.SttUnavailable as exc:
        log.warning("stt unavailable", error=str(exc))
        raise ApiError(
            503, "stt_unavailable", "음성 인식이 지금 응답하지 않습니다. 글로 입력해 주세요."
        ) from exc

    _count_one(current.id)
    log.info(
        "stt transcribed",
        lang=transcript.lang,
        audio_s=round(transcript.duration_s, 2),
        elapsed_ms=round((time.perf_counter() - started) * 1000),
        chars=len(transcript.text),
    )
    return SttOut(text=transcript.text, lang=transcript.lang, duration_s=transcript.duration_s)
