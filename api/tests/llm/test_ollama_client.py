"""Blocking Ollama calls used by ingest headers. Every exchange goes through MockTransport.

ingest 헤더용 동기 Ollama 호출. 모든 교환은 MockTransport를 거친다.
"""

from __future__ import annotations

import json
from collections.abc import Callable

import httpx
import pytest

from api.app.core.config import settings
from api.app.llm import ollama_client, usage

Handler = Callable[[httpx.Request], httpx.Response]


def _install(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def wrapped(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(
        ollama_client,
        "_make_sync_client",
        lambda timeout_s: httpx.Client(transport=httpx.MockTransport(wrapped)),
    )
    return seen


def test_chat_once_sends_thinking_free_deterministic_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _install(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "설명."}})
    )
    out = ollama_client.chat_once(
        "http://ollama:11434/", "qwen3.5:9b", "프롬프트", max_tokens=200, timeout_s=60.0
    )
    assert out == "설명."
    assert str(seen[0].url) == "http://ollama:11434/api/chat"
    assert json.loads(seen[0].content) == {
        "model": "qwen3.5:9b",
        "messages": [{"role": "user", "content": "프롬프트"}],
        "stream": False,
        "think": False,
        "keep_alive": "10m",
        "options": {"temperature": 0, "num_predict": 200, "num_gpu": 99},
    }


async def test_chat_once_adds_its_token_counts_to_the_turn_tally(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install(
        monkeypatch,
        lambda request: httpx.Response(
            200, json={"message": {"content": "답"}, "prompt_eval_count": 812, "eval_count": 96}
        ),
    )
    tally = usage.start_tally()
    ollama_client.chat_once(
        "http://ollama:11434", "qwen3.5:9b", "프롬프트", max_tokens=200, timeout_s=60.0
    )
    assert (tally.input_tokens, tally.output_tokens) == (812, 96)


def test_chat_once_can_send_a_system_message_and_temperature(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Local chat replies send the answer rules as a system message (answer_backend=local).
    # 로컬 채팅 응답은 답변 규칙을 system 메시지로 보낸다 (answer_backend=local).
    seen = _install(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "답."}})
    )
    out = ollama_client.chat_once(
        "http://ollama:11434",
        "qwen3.5:9b",
        "질문",
        max_tokens=4096,
        timeout_s=180.0,
        system="규칙",
        temperature=0.3,
    )
    assert out == "답."
    body = json.loads(seen[0].content)
    assert body["messages"] == [
        {"role": "system", "content": "규칙"},
        {"role": "user", "content": "질문"},
    ]
    assert body["options"] == {"temperature": 0.3, "num_predict": 4096, "num_gpu": 99}
    assert body["think"] is False


def test_chat_once_raises_on_http_error(monkeypatch: pytest.MonkeyPatch) -> None:
    _install(monkeypatch, lambda request: httpx.Response(500))
    with pytest.raises(httpx.HTTPStatusError):
        ollama_client.chat_once("http://ollama:11434", "m", "p", max_tokens=10, timeout_s=1.0)


def test_sync_client_uses_given_timeout() -> None:
    with ollama_client._make_sync_client(42.0) as client:
        assert client.timeout.read == 42.0


@pytest.mark.parametrize(
    ("listed", "model", "expected"),
    [
        (["qwen3.5:9b", "gemma4:e4b"], "qwen3.5:9b", True),
        (["bge-m3:latest"], "bge-m3", True),
        (["qwen3.5:9b-q8_0"], "qwen3.5:9b", False),
        (["qwen3.5:latest"], "qwen3.5:9b", False),
        ([], "qwen3.5:9b", False),
    ],
)
def test_has_model_needs_exact_tag(
    monkeypatch: pytest.MonkeyPatch, listed: list[str], model: str, expected: bool
) -> None:
    # A prefix match would accept a different quantization than the one benchmarked.
    # 앞부분만 맞춰 보면 비교에 쓴 것과 다른 양자화 모델도 통과시킨다.
    seen = _install(
        monkeypatch,
        lambda request: httpx.Response(200, json={"models": [{"name": n} for n in listed]}),
    )
    assert ollama_client.has_model("http://ollama:11434", model, timeout_s=2.0) is expected
    assert str(seen[0].url) == "http://ollama:11434/api/tags"


def test_has_model_raises_when_ollama_down(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    _install(monkeypatch, refuse)
    with pytest.raises(httpx.ConnectError):
        ollama_client.has_model("http://ollama:11434", "qwen3.5:9b", timeout_s=2.0)


def test_chat_once_attaches_images_to_the_message(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = _install(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "판독."}})
    )
    out = ollama_client.chat_once(
        "http://ollama:11434",
        "qwen3.5:9b",
        "옮겨 적으세요",
        max_tokens=2048,
        timeout_s=120.0,
        images=["aW1n"],
    )
    assert out == "판독."
    message = json.loads(seen[0].content)["messages"][0]
    assert message == {"role": "user", "content": "옮겨 적으세요", "images": ["aW1n"]}


def _install_async(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []
    real_async_client = httpx.AsyncClient

    def wrapped(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: real_async_client(transport=httpx.MockTransport(wrapped)),
    )
    return seen


async def test_async_chat_turns_thinking_off_when_asked(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = _install_async(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "{}"}})
    )
    client = ollama_client.OllamaClient(host="http://ollama:11434")
    out = await client.chat(
        "qwen3.5:9b",
        [{"role": "user", "content": "분류"}],
        temperature=0.0,
        format="json",
        think=False,
    )
    assert out == "{}"
    body = json.loads(seen[0].content)
    assert body["think"] is False
    assert body["format"] == "json"
    assert body["options"] == {"temperature": 0.0, "num_gpu": 99}


async def test_async_chat_adds_its_token_counts_to_the_turn_tally(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The router uses this async call; its tokens belong to the turn too.
    # 라우터가 이 비동기 호출을 쓴다. 그 토큰도 턴에 속한다.
    _install_async(
        monkeypatch,
        lambda request: httpx.Response(
            200, json={"message": {"content": "{}"}, "prompt_eval_count": 350, "eval_count": 12}
        ),
    )
    tally = usage.start_tally()
    await ollama_client.OllamaClient(host="http://ollama:11434").chat("qwen3.5:9b", [])
    assert (tally.input_tokens, tally.output_tokens) == (350, 12)


async def test_async_chat_leaves_thinking_to_the_model_by_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _install_async(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "답"}})
    )
    await ollama_client.OllamaClient(host="http://ollama:11434").chat(
        "gemma4:e4b", [{"role": "user", "content": "질문"}]
    )
    assert "think" not in json.loads(seen[0].content)


def test_chat_once_keeps_the_whole_model_on_the_gpu(monkeypatch: pytest.MonkeyPatch) -> None:
    # Beside the reranker service (0.47 GB), Ollama's own fit moved part of qwen3.5:9b to the
    # CPU (57 -> 35 tok/s); num_gpu 99 kept all 33 layers on the GPU (2026-12-06, ADR-032).
    # 리랭커 서비스(0.47GB) 옆에서 Ollama의 자동 배치는 qwen3.5:9b 일부를 CPU로 보냈다
    # (57 -> 35 tok/s). num_gpu 99면 33층 전부 GPU에 남았다 (2026-12-06, ADR-032).
    monkeypatch.setattr(settings, "ollama_num_gpu", 99)
    seen = _install(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "x"}})
    )
    ollama_client.chat_once("http://ollama:11434", "m", "p", max_tokens=8, timeout_s=5.0)
    assert json.loads(seen[0].content)["options"]["num_gpu"] == 99


async def test_async_chat_sends_the_same_gpu_placement(monkeypatch: pytest.MonkeyPatch) -> None:
    # A different num_gpu between calls makes Ollama reload the model, so the router and
    # every chat_once caller must send the same value.
    # 호출마다 num_gpu가 다르면 Ollama가 모델을 다시 올리므로 라우터와 모든 chat_once
    # 호출이 같은 값을 보내야 한다.
    monkeypatch.setattr(settings, "ollama_num_gpu", 77)
    seen = _install_async(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "{}"}})
    )
    await ollama_client.OllamaClient(host="http://ollama:11434").chat("m", [])
    assert json.loads(seen[0].content)["options"]["num_gpu"] == 77


def test_no_num_gpu_leaves_placement_to_ollama(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ollama_num_gpu", None)
    seen = _install(
        monkeypatch, lambda request: httpx.Response(200, json={"message": {"content": "x"}})
    )
    ollama_client.chat_once("http://ollama:11434", "m", "p", max_tokens=8, timeout_s=5.0)
    assert "num_gpu" not in json.loads(seen[0].content)["options"]
