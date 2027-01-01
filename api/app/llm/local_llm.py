"""Client for the local model on the llama.cpp server (ADR-043), OpenAI-compatible API.

llama.cpp 서버의 로컬 모델 클라이언트 (ADR-043), OpenAI 호환 API.
Router, answers, follow-ups, ingest headers and picture reading all use this one model.
라우터·답변·후속 질문·ingest 헤더·사진 판독이 모두 이 모델 하나를 쓴다.
"""

from __future__ import annotations

from typing import Any

import httpx

from api.app.core.config import settings
from api.app.llm import usage


def _url(path: str) -> str:
    return f"{settings.llama_cpp_base_url.rstrip('/')}{path}"


def health_url() -> str:
    return _url("/health")


def _make_sync_client(timeout_s: float) -> httpx.Client:
    """Blocking HTTP client — tests swap in a MockTransport here.

    동기 HTTP 클라이언트 — 테스트는 여기서 MockTransport로 바꾼다.
    """
    return httpx.Client(timeout=timeout_s)


def _body(
    messages: list[dict[str, Any]],
    *,
    temperature: float,
    max_tokens: int | None = None,
    json_mode: bool = False,
    json_schema: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Request body for one non-streaming reply, with thinking off.

    비스트리밍 응답 1회의 요청 본문. 생각은 끈다.
    The server also serves programs that want thinking, so it is turned off per request.
    서버를 생각이 필요한 프로그램도 같이 쓰므로 요청마다 끈다.
    """
    body: dict[str, Any] = {
        "model": settings.llama_cpp_model,
        "messages": messages,
        "stream": False,
        "temperature": temperature,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    if max_tokens is not None:
        body["max_tokens"] = max_tokens
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    if json_schema is not None:
        # The server turns the schema into a grammar, so no other key or value can come
        # out. The model itself never sees the schema.
        # 서버가 스키마를 문법으로 바꾸므로 다른 키나 값이 나올 수 없다. 모델은 스키마를
        # 보지 못한다.
        body["response_format"] = {
            "type": "json_schema",
            "json_schema": {"name": "reply", "schema": json_schema},
        }
    return body


def _read_reply(data: dict[str, Any]) -> str:
    """The reply text; token counts go to the running chat turn (llm/usage).

    응답 글. 토큰 수는 진행 중인 채팅 턴에 더한다 (llm/usage).
    """
    content = data["choices"][0]["message"].get("content") or ""
    counts = data.get("usage") or {}
    usage.record(counts.get("prompt_tokens"), counts.get("completion_tokens"))
    return str(content)


async def chat(
    messages: list[dict[str, Any]],
    *,
    temperature: float,
    max_tokens: int | None = None,
    json_mode: bool = False,
    json_schema: dict[str, Any] | None = None,
    timeout_s: float = 120.0,
) -> str:
    """One async reply (router, follow-up questions); json_mode forces a JSON object,
    json_schema forces one of a given shape.

    비동기 응답 1회 (라우터·후속 질문). json_mode는 JSON 객체를, json_schema는 정해진
    모양의 JSON 객체를 강제한다.
    """
    body = _body(
        messages,
        temperature=temperature,
        max_tokens=max_tokens,
        json_mode=json_mode,
        json_schema=json_schema,
    )
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(_url("/v1/chat/completions"), json=body)
        resp.raise_for_status()
        return _read_reply(resp.json())


def chat_once(
    prompt: str,
    *,
    max_tokens: int,
    timeout_s: float,
    images: list[str] | None = None,
    system: str | None = None,
    temperature: float = 0,
) -> str:
    """One blocking reply (answers, ingest headers, picture reading).

    동기 응답 1회 (답변·ingest 헤더·사진 판독).
    images: base64-encoded PNGs. Chat replies send their rules as a system message and
    sample a little; ingest keeps the defaults (no system message, temperature 0).
    images: base64 PNG. 채팅 응답은 규칙을 system 메시지로 보내고 약간 샘플링한다.
    ingest는 기본값(system 없음, 온도 0)을 쓴다.
    """
    content: str | list[dict[str, Any]] = prompt
    if images:
        content = [
            {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{image}"}}
            for image in images
        ]
        content.append({"type": "text", "text": prompt})
    messages: list[dict[str, Any]] = [{"role": "user", "content": content}]
    if system:
        messages.insert(0, {"role": "system", "content": system})
    body = _body(messages, temperature=temperature, max_tokens=max_tokens)
    with _make_sync_client(timeout_s) as client:
        resp = client.post(_url("/v1/chat/completions"), json=body)
        resp.raise_for_status()
        return _read_reply(resp.json())


def is_ready(*, timeout_s: float) -> bool:
    """Whether the server has loaded the model; raises when it cannot be reached.

    서버가 모델을 다 올렸는지. 서버에 닿지 못하면 예외를 낸다.
    """
    with _make_sync_client(timeout_s) as client:
        return client.get(health_url()).is_success
