"""Header backend switch: availability check and model dispatch. Fake model calls only.

헤더 백엔드 스위치: 사용 가능 확인과 모델 분기. 가짜 모델 호출만.
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from api.app.core.config import settings
from api.app.ingest import header_backend
from api.app.ingest.header_backend import (
    HeaderBackendUnavailableError,
    HeaderGenerationError,
    check_header_backend,
    generate_text,
)
from api.app.llm import ollama_client


class _Recorder:
    """Records calls and replies with a fixed text (or raises).

    호출을 기록하고 고정 문구로 답한다(또는 예외를 낸다).
    """

    def __init__(self, reply: str = "설명.", error: Exception | None = None) -> None:
        self.reply = reply
        self.error = error
        self.calls: list[dict[str, Any]] = []

    def __call__(self, *args: Any, **kwargs: Any) -> str:
        self.calls.append({"args": args, "kwargs": kwargs})
        if self.error is not None:
            raise self.error
        return self.reply


def _never(*args: Any, **kwargs: Any) -> Any:
    raise AssertionError("must not be called")


@pytest.fixture
def local(monkeypatch: pytest.MonkeyPatch) -> _Recorder:
    fake = _Recorder()
    monkeypatch.setattr(settings, "header_backend", "local")
    monkeypatch.setattr(ollama_client, "chat_once", fake)
    monkeypatch.setattr(header_backend, "complete", _never)
    return fake


@pytest.fixture
def haiku(monkeypatch: pytest.MonkeyPatch) -> _Recorder:
    fake = _Recorder()
    monkeypatch.setattr(settings, "header_backend", "haiku")
    monkeypatch.setattr(header_backend, "complete", fake)
    monkeypatch.setattr(ollama_client, "chat_once", _never)
    return fake


# --- generate_text ---


def test_local_backend_calls_ollama_with_header_settings(local: _Recorder) -> None:
    assert generate_text("프롬프트") == "설명."
    assert local.calls == [
        {
            "args": (settings.ollama_base_url, settings.header_model, "프롬프트"),
            "kwargs": {
                "max_tokens": settings.max_tokens_header,
                "timeout_s": settings.header_timeout_s,
            },
        }
    ]


def test_haiku_backend_calls_anthropic_without_system(haiku: _Recorder) -> None:
    assert generate_text("프롬프트") == "설명."
    assert haiku.calls == [
        {
            "args": (),
            "kwargs": {
                "model": settings.model_haiku,
                "system_blocks": [],
                "user_text": "프롬프트",
                "max_tokens": settings.max_tokens_header,
            },
        }
    ]


def test_reply_is_stripped(local: _Recorder) -> None:
    local.reply = "  설명.\n"
    assert generate_text("프롬프트") == "설명."


def test_empty_reply_is_a_failure(local: _Recorder) -> None:
    local.reply = " \n "
    with pytest.raises(HeaderGenerationError, match="returned no text"):
        generate_text("프롬프트")


def test_call_error_becomes_generation_error(local: _Recorder) -> None:
    local.error = httpx.ReadTimeout("slow")
    with pytest.raises(HeaderGenerationError) as caught:
        generate_text("프롬프트")
    assert str(caught.value) == "local header call failed: ReadTimeout"
    assert isinstance(caught.value.__cause__, httpx.ReadTimeout)
    # Error text goes to logs and the ingest report — never the document text.
    # 오류 문구는 로그·ingest 보고에 남는다 — 문서 본문은 절대 넣지 않는다.
    assert "프롬프트" not in str(caught.value)


def test_off_backend_never_calls_a_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "header_backend", "off")
    monkeypatch.setattr(ollama_client, "chat_once", _never)
    monkeypatch.setattr(header_backend, "complete", _never)
    with pytest.raises(HeaderGenerationError, match="off"):
        generate_text("프롬프트")


# --- check_header_backend ---


def test_check_off_needs_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "header_backend", "off")
    monkeypatch.setattr(ollama_client, "has_model", _never)
    check_header_backend()


def test_check_haiku_needs_api_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "header_backend", "haiku")
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    with pytest.raises(HeaderBackendUnavailableError, match="DAJUNG_ANTHROPIC_API_KEY"):
        check_header_backend()


def test_check_haiku_passes_with_key_and_makes_no_call(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "header_backend", "haiku")
    monkeypatch.setattr(settings, "anthropic_api_key", "set-in-env")
    monkeypatch.setattr(header_backend, "complete", _never)
    monkeypatch.setattr(ollama_client, "has_model", _never)
    check_header_backend()


def test_check_local_passes_when_model_pulled(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[str, str, float]] = []

    def fake_has_model(host: str, model: str, *, timeout_s: float) -> bool:
        seen.append((host, model, timeout_s))
        return True

    monkeypatch.setattr(settings, "header_backend", "local")
    monkeypatch.setattr(ollama_client, "has_model", fake_has_model)
    check_header_backend()
    assert seen == [
        (settings.ollama_base_url, settings.header_model, settings.health_probe_timeout_s)
    ]


def test_check_local_fails_when_model_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "header_backend", "local")
    monkeypatch.setattr(ollama_client, "has_model", lambda host, model, *, timeout_s: False)
    with pytest.raises(HeaderBackendUnavailableError, match="ollama pull"):
        check_header_backend()


def test_check_local_fails_when_ollama_down(monkeypatch: pytest.MonkeyPatch) -> None:
    def down(host: str, model: str, *, timeout_s: float) -> bool:
        raise httpx.ConnectError("connection refused")

    monkeypatch.setattr(settings, "header_backend", "local")
    monkeypatch.setattr(ollama_client, "has_model", down)
    with pytest.raises(HeaderBackendUnavailableError, match="unreachable: ConnectError"):
        check_header_backend()
