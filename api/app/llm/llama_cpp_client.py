"""Local LLM client for the llama.cpp server (ADR-043), OpenAI-compatible API.

llama.cpp 서버용 로컬 LLM 클라이언트 (ADR-043), OpenAI 호환 API.
Only request and response shapes live here. ollama_client sends the calls and picks this
format when settings.local_llm_backend is "llama_cpp", so callers stay the same.
요청·응답 모양만 여기 둔다. 호출은 ollama_client가 보내고, settings.local_llm_backend가
"llama_cpp"일 때 이 형식을 고르므로 호출부는 그대로다.
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import settings
from api.app.llm import usage


def enabled() -> bool:
    """Whether local calls go to the llama.cpp server instead of Ollama.

    로컬 호출이 Ollama 대신 llama.cpp 서버로 가는지.
    """
    return settings.local_llm_backend == "llama_cpp"


def chat_url() -> str:
    return f"{settings.llama_cpp_base_url.rstrip('/')}/v1/chat/completions"


def health_url() -> str:
    return f"{settings.llama_cpp_base_url.rstrip('/')}/health"


def chat_body(
    messages: list[dict[str, Any]],
    *,
    temperature: float,
    max_tokens: int | None = None,
    json_mode: bool = False,
) -> dict[str, Any]:
    """Request body for one non-streaming reply, with thinking off.

    비스트리밍 응답 1회의 요청 본문. 생각은 끈다.
    The server also serves programs that want thinking, so it is turned off per request.
    서버를 생각이 필요한 프로그램도 같이 쓰므로 요청마다 끈다.
    Ollama-style `images` (base64) become image_url parts.
    Ollama 방식의 `images`(base64)는 image_url 조각으로 바꾼다.
    """
    body: dict[str, Any] = {
        "model": settings.llama_cpp_model,
        "messages": [_message(message) for message in messages],
        "stream": False,
        "temperature": temperature,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    if max_tokens is not None:
        body["max_tokens"] = max_tokens
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    return body


def _message(message: dict[str, Any]) -> dict[str, Any]:
    images = message.get("images")
    if not images:
        return message
    parts: list[dict[str, Any]] = [
        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{image}"}}
        for image in images
    ]
    parts.append({"type": "text", "text": message["content"]})
    return {"role": message["role"], "content": parts}


def read_reply(data: dict[str, Any]) -> str:
    """The reply text; token counts go to the running chat turn (llm/usage).

    응답 글. 토큰 수는 진행 중인 채팅 턴에 더한다 (llm/usage).
    """
    content = data["choices"][0]["message"].get("content") or ""
    counts = data.get("usage") or {}
    usage.record(counts.get("prompt_tokens"), counts.get("completion_tokens"))
    return str(content)
