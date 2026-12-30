"""Which model writes ingest headers, and whether it can run now (ADR-031).

ingest 헤더를 어느 모델이 쓰는지, 지금 쓸 수 있는지 (ADR-031).
settings.header_backend: "local" = Ollama header_model (default, nothing leaves the
server), "haiku" = model_haiku over the Anthropic API (set by hand only), "off" = no
model — headers keep the metadata line only.
settings.header_backend: "local" = Ollama header_model (기본, 서버 밖으로 나가는 것
없음), "haiku" = Anthropic API의 model_haiku (손으로 설정할 때만), "off" = 모델 없음
— 헤더는 메타데이터 줄만 남는다.
"""

from __future__ import annotations

from api.app.core.config import settings
from api.app.llm import ollama_client
from api.app.llm.anthropic_client import complete


class HeaderBackendUnavailableError(RuntimeError):
    """The configured header backend cannot run — an ingest run must not start.

    설정된 헤더 백엔드를 쓸 수 없다 — ingest 실행을 시작하면 안 된다.
    """


class HeaderGenerationError(RuntimeError):
    """One header-model call failed or returned no text.

    헤더 모델 호출 1회가 실패했거나 빈 결과를 돌려줬다.
    """


def check_header_backend() -> None:
    """Raise HeaderBackendUnavailableError when the backend cannot run; no model call.

    백엔드를 쓸 수 없으면 HeaderBackendUnavailableError를 낸다. 모델은 부르지 않는다.
    """
    backend = settings.header_backend
    if backend == "off":
        return
    if backend == "haiku":
        if not settings.anthropic_api_key:
            raise HeaderBackendUnavailableError(
                "header backend haiku needs DAJUNG_ANTHROPIC_API_KEY"
            )
        return
    try:
        pulled = ollama_client.has_model(
            settings.ollama_base_url,
            settings.header_model,
            timeout_s=settings.health_probe_timeout_s,
        )
    except Exception as exc:
        raise HeaderBackendUnavailableError(f"Ollama unreachable: {type(exc).__name__}") from exc
    if not pulled and settings.local_llm_backend == "llama_cpp":
        raise HeaderBackendUnavailableError("the llm server is not ready")
    if not pulled:
        raise HeaderBackendUnavailableError(
            f"model {settings.header_model} is not pulled — "
            f"run: ollama pull {settings.header_model}"
        )


def generate_text(prompt: str) -> str:
    """One call to the configured header model; stripped text, never empty.

    설정된 헤더 모델 호출 1회. 앞뒤 공백을 뺀 결과이며 비어 있지 않다.
    Any failure becomes HeaderGenerationError carrying the error type only —
    never the prompt, which holds document text.
    모든 실패는 오류 종류만 담은 HeaderGenerationError가 된다 — 문서 본문이 든
    프롬프트는 절대 넣지 않는다.
    """
    backend = settings.header_backend
    if backend == "off":
        raise HeaderGenerationError("header backend is off")
    try:
        if backend == "local":
            text = ollama_client.chat_once(
                settings.ollama_base_url,
                settings.header_model,
                prompt,
                max_tokens=settings.max_tokens_header,
                timeout_s=settings.header_timeout_s,
            )
        else:
            text = complete(
                model=settings.model_haiku,
                system_blocks=[],
                user_text=prompt,
                max_tokens=settings.max_tokens_header,
            )
    except Exception as exc:
        raise HeaderGenerationError(f"{backend} header call failed: {type(exc).__name__}") from exc
    text = text.strip()
    if not text:
        raise HeaderGenerationError(f"{backend} header call returned no text")
    return text
