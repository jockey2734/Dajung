"""Local calls on the llama.cpp server (ADR-043). Every exchange goes through MockTransport.

llama.cpp 서버로 가는 로컬 호출 (ADR-043). 모든 교환은 MockTransport를 거친다.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from api.app.core.config import settings
from api.app.ingest import header_backend
from api.app.llm import chat_backend, follow_ups, ollama_client, usage

GEMMA = "gemma-4-26B-A4B-it-qat-UD-Q4_K_XL"


def _reply(text: str) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": text}}],
            "usage": {"prompt_tokens": 11, "completion_tokens": 7},
        },
    )


@pytest.fixture
def serve(
    monkeypatch: pytest.MonkeyPatch,
) -> Callable[[Callable[[httpx.Request], httpx.Response]], list[httpx.Request]]:
    """Turn the llama.cpp backend on and answer its calls; returns the requests seen.

    llama.cpp 백엔드를 켜고 호출에 답한다. 받은 요청을 돌려준다.
    """
    monkeypatch.setattr(settings, "local_llm_backend", "llama_cpp")
    monkeypatch.setattr(settings, "llama_cpp_base_url", "http://llm:8080/")

    def install(handler: Callable[[httpx.Request], httpx.Response]) -> list[httpx.Request]:
        seen: list[httpx.Request] = []

        def wrapped(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return handler(request)

        transport = httpx.MockTransport(wrapped)
        real_async, real_sync = httpx.AsyncClient, httpx.Client

        def make_async(**kwargs: Any) -> httpx.AsyncClient:
            return real_async(transport=transport, **kwargs)

        monkeypatch.setattr(httpx, "AsyncClient", make_async)
        monkeypatch.setattr(
            ollama_client,
            "_make_sync_client",
            lambda timeout_s: real_sync(transport=transport, timeout=timeout_s),
        )
        return seen

    return install


def test_chat_once_sends_an_openai_request_with_thinking_off(serve: Any) -> None:
    seen = serve(lambda request: _reply("설명."))
    out = ollama_client.chat_once(
        "http://ollama:11434", "qwen3.5:9b", "질문", max_tokens=200, timeout_s=5.0, system="규칙"
    )
    assert out == "설명."
    assert str(seen[0].url) == "http://llm:8080/v1/chat/completions"
    assert json.loads(seen[0].content) == {
        "model": GEMMA,
        "messages": [
            {"role": "system", "content": "규칙"},
            {"role": "user", "content": "질문"},
        ],
        "stream": False,
        "temperature": 0,
        "max_tokens": 200,
        "chat_template_kwargs": {"enable_thinking": False},
    }


def test_chat_once_sends_pictures_as_image_parts(serve: Any) -> None:
    seen = serve(lambda request: _reply("글자"))
    ollama_client.chat_once("h", "m", "옮겨 적어라", max_tokens=9, timeout_s=5.0, images=["QUJD"])
    assert json.loads(seen[0].content)["messages"] == [
        {
            "role": "user",
            "content": [
                {"type": "image_url", "image_url": {"url": "data:image/png;base64,QUJD"}},
                {"type": "text", "text": "옮겨 적어라"},
            ],
        }
    ]


def test_chat_once_counts_tokens(serve: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    serve(lambda request: _reply("답"))
    counted: list[tuple[Any, Any]] = []
    monkeypatch.setattr(usage, "record", lambda *counts: counted.append(counts))
    ollama_client.chat_once("h", "m", "p", max_tokens=9, timeout_s=5.0)
    assert counted == [(11, 7)]


def test_chat_once_raises_when_the_server_fails(serve: Any) -> None:
    serve(lambda request: httpx.Response(503))
    with pytest.raises(httpx.HTTPStatusError):
        ollama_client.chat_once("h", "m", "p", max_tokens=9, timeout_s=5.0)


async def test_router_chat_asks_for_json(serve: Any) -> None:
    seen = serve(lambda request: _reply('{"route":"unclear"}'))
    client = ollama_client.OllamaClient(host="http://ollama:11434")
    out = await client.chat(
        "qwen3.5:9b", [{"role": "user", "content": "q"}], format="json", temperature=0.0
    )
    assert out == '{"route":"unclear"}'
    body = json.loads(seen[0].content)
    assert body["response_format"] == {"type": "json_object"}
    assert "max_tokens" not in body


async def test_follow_ups_use_the_llama_cpp_server(serve: Any) -> None:
    seen = serve(lambda request: _reply('["다음 질문은?"]'))
    assert await follow_ups.generate_follow_ups("질문", "답") == ["다음 질문은?"]
    assert seen[0].url.path == "/v1/chat/completions"
    assert json.loads(seen[0].content)["max_tokens"] == settings.max_tokens_followups


@pytest.mark.parametrize(("status", "ready"), [(200, True), (503, False)])
def test_has_model_reads_server_health(serve: Any, status: int, ready: bool) -> None:
    seen = serve(lambda request: httpx.Response(status))
    assert ollama_client.has_model("h", "m", timeout_s=2.0) is ready
    assert seen[0].url.path == "/health"


def test_header_check_does_not_suggest_ollama_pull(
    serve: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    serve(lambda request: httpx.Response(503))
    monkeypatch.setattr(settings, "header_backend", "local")
    with pytest.raises(header_backend.HeaderBackendUnavailableError, match="not ready"):
        header_backend.check_header_backend()


def test_replies_are_stored_under_the_real_model_name(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "local_llm_backend", "llama_cpp")
    assert chat_backend.answer_model("claude-x", "local") == GEMMA
    assert chat_backend.answer_model("claude-x", "anthropic") == "claude-x"
    assert chat_backend.provider_of(GEMMA) == "llama_cpp"
    assert chat_backend.provider_of("qwen3.5:9b") == "ollama"
