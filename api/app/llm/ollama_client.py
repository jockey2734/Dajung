"""Local LLM client for Dajung Ark — Ollama backend.

Dajung Ark의 로컬 LLM 클라이언트 — Ollama 백엔드.
Used for the router/judge nodes and optional fully-local generation.
라우터/판정 노드, 그리고 선택적 완전 로컬 생성에 쓴다.
"""

from __future__ import annotations

import os

import httpx

from api.app.core.config import settings
from api.app.llm import llama_cpp_client, usage

# ==========================================================================
# Local Model Registry — Dajung Ark   (조사 기준: 2026-05)
# --------------------------------------------------------------------------
# 하드웨어: RTX 2070 SUPER 8GB VRAM (업그레이드 계획 없음).
# 서빙: Ollama. vLLM 미사용 — 다중 동시요청 처리량용 엔진이라 본 규모
#       (운영진 5-6명)에 불필요하고, Turing 세대 GPU 지원도 제한적이다.
# 원칙: 8GB 한계상 Ollama는 한 번에 한 모델만 GPU에 상주한다. Ollama가 자동으로
#       로드/언로드한다. 모델 비교는 순차 스왑으로 한다 (동시 상주 불가).
#       같은 GPU에 리랭커 서비스(llama.cpp, 0.47GB)가 함께 상주한다 (ADR-032) —
#       모든 호출이 options.num_gpu를 같은 값으로 보내 qwen3.5:9b가 전부 GPU에 남는다.
# 주의: 아래 태그는 시작점이다. 정확한 최신 태그는 ollama.com/library 에서
#       확인하고 .env 로 덮어쓴다.
#
# [라우터 / 판정용 — 작고 빠른 모델]
#   gemma4:e4b   Gemma 4 E4B. 총 8B / 유효 4.5B. Q4 약 5GB. 2026-04 출시.
#                2026-12까지 기본 라우터 → qwen3.5:9b로 교체(아래).
#   gemma4:e2b   더 작고 빠름 (총 5B / 유효 2B). 라우팅만이면 충분.
#   qwen3:4b     Qwen3 4B. 빠른 대안.
#
# [생성용 8B급 — PoC 실험 대상 3종]
#   gemma4:e4b   위와 동일 모델. 라우팅 + 생성 겸용 가능.
#   qwen3:8b     Qwen3(3.0) 8B. Q4 약 5GB. Ollama에서 바로 동작 확인됨.
#   llama3.1:8b  Llama 3.1 8B. Q4 약 5GB. Llama 계열의 실행 가능 옵션.
#
# [ingest 헤더·OCR·라우터 — 채택 (ADR-031, 2026-12)]
#   qwen3.5:9b   Qwen 3.5 9B (2026-03, 소형군 최상위). Q4 약 6.6GB —
#                8GB에서 KV 캐시 여유가 ~1.4GB로 빠듯(짧은 컨텍스트만).
#                Ollama 0.31.2에서 동작 확인(2026-11-04 헤더 비교).
#                thinking 기본 on → chat_once()가 think=False로 끈다.
#                라우터 겸용(2026-12) — 헤더·OCR·라우터가 한 모델이라 GPU 교체 없음.
#
# [본 사양에서 구동 불가 — 참고]
#   Llama 4 (Scout 109B MoE 등)  전부 대형 MoE, 60GB+ 필요. 8B 변형 없음.
#   gemma4:26b / gemma4:31b      18~20GB+ 필요.
#   qwen3.5:27b 이상             너무 큼.
#
# [결론] 8B급 실험 3종: gemma4:e4b / qwen3:8b / llama3.1:8b.
#        PoC에서 한국어 응답 품질·속도를 비교한 뒤 LOCAL_GEN_MODEL 확정.
#        라우터는 qwen3.5:9b (2026-12, 헤더·OCR과 같은 모델 — ADR-031).
# ==========================================================================

OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "http://ollama:11434")

# Default models — override via .env.
# 기본 모델 — .env 로 덮어쓴다.
ROUTER_MODEL = os.environ.get("ROUTER_MODEL", "qwen3.5:9b")
LOCAL_GEN_MODEL = os.environ.get("LOCAL_GEN_MODEL", "qwen3:8b")

# 8B-class candidates — swap one at a time to compare in PoC.
# 8B급 후보 — PoC에서 한 번에 하나씩 스왑해 비교한다.
LOCAL_MODEL_CANDIDATES = ["gemma4:e4b", "qwen3:8b", "llama3.1:8b"]


def _options(**values: float | int) -> dict[str, float | int]:
    """Per-request model options, with the GPU placement every call shares.

    요청별 모델 옵션 — 모든 호출이 같이 쓰는 GPU 배치를 더한다.
    A num_gpu that differs between calls makes Ollama reload the model (ADR-032).
    호출마다 num_gpu가 다르면 Ollama가 모델을 다시 올린다 (ADR-032).
    """
    options = dict(values)
    if settings.ollama_num_gpu is not None:
        options["num_gpu"] = settings.ollama_num_gpu
    return options


class OllamaClient:
    """Thin async client over Ollama's chat API.

    Ollama chat API에 대한 얇은 async 클라이언트.
    """

    def __init__(self, host: str = OLLAMA_HOST) -> None:
        self._host = host.rstrip("/")

    async def chat(
        self,
        model: str,
        messages: list[dict[str, str]],
        *,
        temperature: float = 0.6,
        keep_alive: str = "5m",
        format: str | None = None,
        think: bool | None = None,
    ) -> str:
        """Run a non-streaming chat completion on a local model.

        로컬 모델로 비스트리밍 채팅 완성을 실행한다.
        keep_alive controls how long Ollama keeps the model in VRAM.
        keep_alive은 Ollama가 모델을 VRAM에 유지하는 시간을 정한다.
        format="json" forces structured output (router node).
        format="json"은 구조화 출력을 강제한다 (라우터 노드).
        think=False turns thinking off on models that think by default (qwen3.5);
        None leaves the model's default.
        think=False는 기본으로 생각하는 모델(qwen3.5)의 생각을 끈다. None이면 모델 기본값.
        """
        if llama_cpp_client.enabled():
            async with httpx.AsyncClient(timeout=120.0) as client:
                resp = await client.post(
                    llama_cpp_client.chat_url(),
                    json=llama_cpp_client.chat_body(
                        messages, temperature=temperature, json_mode=format == "json"
                    ),
                )
                resp.raise_for_status()
                return llama_cpp_client.read_reply(resp.json())
        body: dict[str, object] = {
            "model": model,
            "messages": messages,
            "stream": False,
            "keep_alive": keep_alive,
            "options": _options(temperature=temperature),
        }
        if format is not None:
            body["format"] = format
        if think is not None:
            body["think"] = think
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.post(f"{self._host}/api/chat", json=body)
            resp.raise_for_status()
            data = resp.json()
            content: str = data["message"]["content"]
        # Router tokens count toward the running chat turn (llm/usage).
        # 라우터 토큰도 진행 중인 채팅 턴에 더한다 (llm/usage).
        usage.record(data.get("prompt_eval_count"), data.get("eval_count"))
        return content

    async def unload(self, model: str) -> None:
        """Evict a model from VRAM immediately (keep_alive=0).

        모델을 VRAM에서 즉시 내린다 (keep_alive=0).
        8GB 한계상, 다른 모델을 올리기 전 이전 모델을 명시적으로 내릴 때 쓴다.
        """
        async with httpx.AsyncClient(timeout=30.0) as client:
            await client.post(
                f"{self._host}/api/chat",
                json={"model": model, "messages": [], "keep_alive": 0},
            )

    async def is_available(self, model: str) -> bool:
        """Check whether a model is pulled and ready.

        모델이 pull되어 사용 가능한지 확인한다.
        """
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{self._host}/api/tags")
            resp.raise_for_status()
            names = {m["name"] for m in resp.json().get("models", [])}
            return any(n.startswith(model) for n in names)


def _make_sync_client(timeout_s: float) -> httpx.Client:
    """Blocking HTTP client for ingest — tests swap in a MockTransport here.

    ingest용 동기 HTTP 클라이언트 — 테스트는 여기서 MockTransport로 바꾼다.
    """
    return httpx.Client(timeout=timeout_s)


def chat_once(
    host: str,
    model: str,
    prompt: str,
    *,
    max_tokens: int,
    timeout_s: float,
    keep_alive: str = "10m",
    images: list[str] | None = None,
    system: str | None = None,
    temperature: float = 0,
) -> str:
    """One blocking, deterministic, thinking-free chat call (ingest headers, ADR-031).

    결정적·생각 없는 동기 채팅 호출 1회 (ingest 헤더, ADR-031).
    qwen3.5 thinks by default and would spend num_predict on it, so think is off.
    qwen3.5는 기본으로 생각하며 num_predict를 거기에 써 버리므로 think를 끈다.
    images: base64-encoded pictures for a vision model (scanned PDF pages).
    images: 비전 모델용 base64 이미지 (스캔 PDF 쪽).
    system / temperature: local chat replies send their rules as a system message and
    sample a little; ingest keeps the defaults (no system message, temperature 0).
    system / temperature: 로컬 채팅 응답은 규칙을 system 메시지로 보내고 약간 샘플링한다.
    ingest는 기본값(system 없음, 온도 0)을 쓴다.
    """
    message: dict[str, object] = {"role": "user", "content": prompt}
    if images:
        message["images"] = images
    messages: list[dict[str, object]] = [message]
    if system:
        messages.insert(0, {"role": "system", "content": system})
    if llama_cpp_client.enabled():
        with _make_sync_client(timeout_s) as client:
            resp = client.post(
                llama_cpp_client.chat_url(),
                json=llama_cpp_client.chat_body(
                    messages, temperature=temperature, max_tokens=max_tokens
                ),
            )
            resp.raise_for_status()
            return llama_cpp_client.read_reply(resp.json())
    body: dict[str, object] = {
        "model": model,
        "messages": messages,
        "stream": False,
        "think": False,
        "keep_alive": keep_alive,
        "options": _options(temperature=temperature, num_predict=max_tokens),
    }
    with _make_sync_client(timeout_s) as client:
        resp = client.post(f"{host.rstrip('/')}/api/chat", json=body)
        resp.raise_for_status()
        data = resp.json()
        content: str = data["message"]["content"]
    # Prompt and reply token counts for the running chat turn, if any (llm/usage).
    # 진행 중인 채팅 턴이 있으면 프롬프트·응답 토큰 수를 더한다 (llm/usage).
    usage.record(data.get("prompt_eval_count"), data.get("eval_count"))
    return content


def has_model(host: str, model: str, *, timeout_s: float) -> bool:
    """Whether Ollama answers and has `model` pulled (exact tag, or `model:latest`).

    Ollama가 응답하고 `model`이 pull돼 있는지 (정확한 태그 또는 `model:latest`).
    The llama.cpp server has one model, so there it only has to be ready.
    llama.cpp 서버는 모델이 하나라 준비됐는지만 본다.
    """
    if llama_cpp_client.enabled():
        with _make_sync_client(timeout_s) as client:
            return client.get(llama_cpp_client.health_url()).is_success
    with _make_sync_client(timeout_s) as client:
        resp = client.get(f"{host.rstrip('/')}/api/tags")
        resp.raise_for_status()
        names = {str(item.get("name", "")) for item in resp.json().get("models", [])}
    return model in names or f"{model}:latest" in names
