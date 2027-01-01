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
from api.app.llm import chat_backend, follow_ups, local_llm, usage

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
    """Answer the calls to the llama.cpp server; returns the requests seen.

    llama.cpp 서버로 가는 호출에 답한다. 받은 요청을 돌려준다.
    """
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
            local_llm,
            "_make_sync_client",
            lambda timeout_s: real_sync(transport=transport, timeout=timeout_s),
        )
        return seen

    return install


def test_chat_once_sends_an_openai_request_with_thinking_off(serve: Any) -> None:
    seen = serve(lambda request: _reply("설명."))
    out = local_llm.chat_once("질문", max_tokens=200, timeout_s=5.0, system="규칙")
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
    local_llm.chat_once("옮겨 적어라", max_tokens=9, timeout_s=5.0, images=["QUJD"])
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
    local_llm.chat_once("p", max_tokens=9, timeout_s=5.0)
    assert counted == [(11, 7)]


def test_chat_once_raises_when_the_server_fails(serve: Any) -> None:
    serve(lambda request: httpx.Response(503))
    with pytest.raises(httpx.HTTPStatusError):
        local_llm.chat_once("p", max_tokens=9, timeout_s=5.0)


async def test_router_chat_asks_for_json(serve: Any) -> None:
    seen = serve(lambda request: _reply('{"route":"unclear"}'))
    out = await local_llm.chat([{"role": "user", "content": "q"}], json_mode=True, temperature=0.0)
    assert out == '{"route":"unclear"}'
    body = json.loads(seen[0].content)
    assert body["response_format"] == {"type": "json_object"}
    assert "max_tokens" not in body


async def test_router_chat_can_hold_the_reply_to_a_schema(serve: Any) -> None:
    # 운하 2027-01-02: the router's reply is held to its schema by the server.
    # 운하 2027-01-02: 라우터 응답은 서버가 스키마로 강제한다.
    schema = {"type": "object", "properties": {"route": {"type": "string"}}}
    seen = serve(lambda request: _reply('{"route":"chat"}'))
    out = await local_llm.chat(
        [{"role": "user", "content": "q"}], json_schema=schema, temperature=0.0
    )
    assert out == '{"route":"chat"}'
    body = json.loads(seen[0].content)
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "reply", "schema": schema},
    }


async def test_follow_ups_use_the_llama_cpp_server(serve: Any) -> None:
    seen = serve(lambda request: _reply('["다음 질문은?"]'))
    assert await follow_ups.generate_follow_ups("질문", "답") == ["다음 질문은?"]
    assert seen[0].url.path == "/v1/chat/completions"
    assert json.loads(seen[0].content)["max_tokens"] == settings.max_tokens_followups


@pytest.mark.parametrize(("status", "ready"), [(200, True), (503, False)])
def test_is_ready_reads_server_health(serve: Any, status: int, ready: bool) -> None:
    seen = serve(lambda request: httpx.Response(status))
    assert local_llm.is_ready(timeout_s=2.0) is ready
    assert seen[0].url.path == "/health"


def test_replies_are_stored_under_the_real_model_name() -> None:
    assert chat_backend.answer_model("claude-x", "local") == GEMMA
    assert chat_backend.answer_model("claude-x", "anthropic") == "claude-x"
    assert chat_backend.provider_of(GEMMA) == "llama_cpp"


def test_is_ready_raises_when_the_server_is_down(serve: Any) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    serve(refuse)
    with pytest.raises(httpx.ConnectError):
        local_llm.is_ready(timeout_s=2.0)


def test_sync_client_uses_given_timeout() -> None:
    with local_llm._make_sync_client(42.0) as client:
        assert client.timeout.read == 42.0
