"""Validate deployment invariants in rendered Docker Compose configuration.

렌더링된 Docker Compose 설정의 배포 불변 조건을 검증한다.
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any, cast

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_SERVICES = {"api", "caddy", "llm", "postgres", "qdrant", "reranker", "stt", "web"}
EXPECTED_QDRANT_TEST = [
    "CMD-SHELL",
    "bash -c ':> /dev/tcp/127.0.0.1/6333' || exit 1",
]
# The api image runs as root, so huggingface_hub caches under /root/.cache.
# api 이미지는 root로 실행되므로 huggingface_hub 캐시는 /root/.cache 아래에 생긴다.
HF_CACHE_TARGET = "/root/.cache/huggingface"
HF_CACHE_VOLUME = "hf_cache"
ANSWER_ENV = ("DAJUNG_ANSWER_BACKEND", "DAJUNG_LLAMA_CPP_BASE_URL", "DAJUNG_LLAMA_CPP_MODEL")
# Must match Settings.rerank_threshold / rerank_confident / rerank_top_k: compose passes
# these to the api, so a stale value here silently overrides the code default.
# Settings.rerank_threshold / rerank_confident / rerank_top_k와 같아야 한다: compose가
# api에 넘기므로 여기 값이 낡으면 코드 기본값을 조용히 덮어쓴다.
RERANK_ENV = {
    "DAJUNG_RERANK_THRESHOLD": "0.2",
    "DAJUNG_RERANK_CONFIDENT": "0.5",
    "DAJUNG_RERANK_TOP_K": "8",
}
# The GPU reranker service (ADR-032): a pinned image, the model read-only, reachable only
# on backnet, and a healthcheck that sends a real rerank so it reports healthy only once
# warm. The api env must point at it.
# GPU 리랭커 서비스 (ADR-032): 이미지 고정, 모델 읽기 전용, backnet에서만 접근, 실제
# 리랭크를 보내는 헬스체크(데워진 뒤에만 healthy). api env가 이 서비스를 가리켜야 한다.
RERANKER_MODEL_TARGET = "/models"
# The image compiles the RTX 2070's kernels on first use; a kept cache with room for them
# turns a ~27 s first request into a 2 s start.
# 이 이미지는 RTX 2070 커널을 처음 쓸 때 컴파일한다. 넉넉한 캐시를 유지하면 ~27초 첫
# 요청이 2초 시동이 된다.
RERANKER_CACHE_TARGET = "/cudacache"
RERANKER_CACHE_VOLUME = "reranker_cuda_cache"
RERANKER_ENV = {
    "DAJUNG_RERANK_BACKEND": "server",
    "DAJUNG_RERANK_URL": "http://reranker:8080",
}
EXPECTED_MAKE_COMMANDS = {
    "ingest": "docker compose exec api dajung ingest $(or $(DIR),data/knowledge)",
    "dry": "docker compose exec api dajung ingest $(or $(DIR),data) --dry-run",
    "ask": 'docker compose exec api dajung ask "$(Q)"',
    "stats": "docker compose exec api dajung stats",
}


def require(condition: bool, message: str) -> None:
    """Raise a readable validation error when a deployment invariant fails.

    배포 불변 조건이 깨지면 읽기 쉬운 검증 오류를 발생시킨다.
    """
    if not condition:
        raise RuntimeError(message)


def compose_config(*files: str) -> dict[str, Any]:
    """Render a Compose configuration as structured JSON.

    Compose 설정을 구조화된 JSON으로 렌더링한다.
    """
    command = ["docker", "compose", "--env-file", ".env.example"]
    for file in files:
        command.extend(("-f", file))
    command.extend(("config", "--format", "json"))
    completed = subprocess.run(
        command,
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return cast(dict[str, Any], json.loads(completed.stdout))


def validate_services(config: dict[str, Any]) -> None:
    """Validate service membership, healthchecks, and production ports.

    서비스 구성, 헬스체크, 운영 포트를 검증한다.
    """
    services = config["services"]
    require(
        set(services) == EXPECTED_SERVICES, "compose must define exactly eight expected services"
    )
    missing_healthchecks = [
        name for name, service in services.items() if not service.get("healthcheck")
    ]
    require(not missing_healthchecks, f"services missing healthchecks: {missing_healthchecks}")

    port_publishers = {name for name, service in services.items() if service.get("ports")}
    require(port_publishers == {"caddy"}, "production ports must be published only by caddy")
    # HTTPS only (운하 2026-12-09): no plain-HTTP port.
    # HTTPS만 (운하 2026-12-09): 평문 HTTP 포트 없음.
    published = {str(port.get("published")) for port in config["services"]["caddy"]["ports"]}
    require(published == {"443"}, f"production caddy must publish only 443, got {published}")


def validate_s25(config: dict[str, Any]) -> None:
    """Validate the S25 Qdrant probe and writable API data bind.

    S25 Qdrant probe와 쓰기 가능한 API data bind를 검증한다.
    """
    services = config["services"]
    qdrant_test = services["qdrant"]["healthcheck"]["test"]
    require(qdrant_test == EXPECTED_QDRANT_TEST, "qdrant must use the bash /dev/tcp probe")

    data_volumes = [
        volume
        for volume in services["api"].get("volumes", [])
        if volume.get("target") == "/app/data"
    ]
    require(len(data_volumes) == 1, "api must have exactly one /app/data volume")
    data_volume = data_volumes[0]
    require(data_volume.get("type") == "bind", "/app/data must be a bind mount")
    require(
        Path(data_volume["source"]).resolve() == (ROOT / "data").resolve(),
        "/app/data must bind the repository data directory",
    )
    require(not data_volume.get("read_only", False), "/app/data must be writable")


def validate_model_cache(config: dict[str, Any]) -> None:
    """Validate that the API keeps downloaded embedding/rerank models across recreates.

    API가 내려받은 임베딩·리랭크 모델을 컨테이너 재생성 후에도 유지하는지 검증한다.
    Without it every recreate re-downloads BGE-M3 (~4 GB) and the reranker on first use.
    없으면 재생성할 때마다 첫 사용 시 BGE-M3(~4GB)와 리랭커를 다시 내려받는다.
    """
    cache_volumes = [
        volume
        for volume in config["services"]["api"].get("volumes", [])
        if volume.get("target") == HF_CACHE_TARGET
    ]
    require(len(cache_volumes) == 1, f"api must mount exactly one {HF_CACHE_TARGET} volume")
    require(
        cache_volumes[0].get("type") == "volume",
        f"{HF_CACHE_TARGET} must be a named volume, not a bind mount",
    )
    require(HF_CACHE_VOLUME in config.get("volumes", {}), f"missing named volume {HF_CACHE_VOLUME}")


def validate_local_answer(config: dict[str, Any]) -> None:
    """Validate that the api gets the answer switch and the local model address.

    api가 답변 전환 설정과 로컬 모델 주소를 받는지 검증한다.
    """
    services = config["services"]
    api_env = services["api"].get("environment") or {}
    missing = [name for name in ANSWER_ENV if name not in api_env]
    require(not missing, f"api environment is missing {missing}")


def validate_rerank(config: dict[str, Any]) -> None:
    """Validate the rerank floor and confident line passed to the api.

    api에 넘기는 리랭크 하한·확신선을 검증한다.
    """
    api_env = config["services"]["api"].get("environment") or {}
    for name, expected in RERANK_ENV.items():
        require(api_env.get(name) == expected, f"api must set {name}={expected}")


def validate_stt(config: dict[str, Any]) -> None:
    """Validate the CPU speech-to-text service (ADR-046).

    CPU 음성 인식 서비스를 검증한다 (ADR-046).
    Audio must stay on backnet: no published port, no other network, no GPU, models read-only.
    음성은 backnet 안에 머문다: 공개 포트·다른 네트워크·GPU 없음, 모델은 읽기 전용.
    """
    stt = config["services"]["stt"]
    require(set(stt.get("networks") or {}) == {"backnet"}, "stt must join only backnet")
    require(not stt.get("ports"), "stt must not publish a port")
    require(not stt.get("deploy", {}).get("resources"), "stt must not reserve the GPU")
    models = [volume for volume in stt.get("volumes", []) if volume.get("target") == "/models"]
    require(
        len(models) == 1 and models[0].get("read_only", False), "stt must mount /models read-only"
    )
    require(
        Path(models[0]["source"]).resolve() == (ROOT / "models" / "stt").resolve(),
        "stt /models must bind models/stt",
    )
    require(
        "dajung-stt" in " ".join(stt["healthcheck"]["test"]),
        "stt healthcheck must use dajung-stt health",
    )


def validate_reranker(config: dict[str, Any]) -> None:
    """Validate the GPU reranker service and the api settings that point at it.

    GPU 리랭커 서비스와 그 서비스를 가리키는 api 설정을 검증한다.
    """
    reranker = config["services"]["reranker"]
    require("@sha256:" in reranker["image"], "reranker image must be pinned by digest")
    require(set(reranker.get("networks") or {}) == {"backnet"}, "reranker must join only backnet")
    require("--reranking" in reranker.get("command", []), "reranker must serve /rerank")
    devices = (
        reranker.get("deploy", {}).get("resources", {}).get("reservations", {}).get("devices", [])
    )
    require(
        any("gpu" in device.get("capabilities", []) for device in devices),
        "reranker must reserve the GPU",
    )
    models = [
        volume
        for volume in reranker.get("volumes", [])
        if volume.get("target") == RERANKER_MODEL_TARGET
    ]
    require(len(models) == 1, f"reranker must mount exactly one {RERANKER_MODEL_TARGET} volume")
    require(models[0].get("read_only", False), f"{RERANKER_MODEL_TARGET} must be read-only")
    env = reranker.get("environment") or {}
    require(
        env.get("CUDA_CACHE_PATH") == RERANKER_CACHE_TARGET, "reranker must keep its CUDA cache"
    )
    require(int(env.get("CUDA_CACHE_MAXSIZE", 0)) >= 2**30, "reranker CUDA cache needs >= 1 GiB")
    caches = [
        volume
        for volume in reranker.get("volumes", [])
        if volume.get("target") == RERANKER_CACHE_TARGET
    ]
    require(
        len(caches) == 1
        and caches[0].get("type") == "volume"
        and caches[0].get("source") == RERANKER_CACHE_VOLUME,
        f"reranker must mount the named volume {RERANKER_CACHE_VOLUME} at {RERANKER_CACHE_TARGET}",
    )
    test = " ".join(reranker["healthcheck"]["test"])
    require("/rerank" in test, "reranker healthcheck must send a real rerank to warm it")
    api_env = config["services"]["api"].get("environment") or {}
    for name, expected in RERANKER_ENV.items():
        require(api_env.get(name) == expected, f"api must set {name}={expected}")


def validate_llm(config: dict[str, Any], *, published: bool) -> None:
    """Validate the shared local LLM: pinned, read-only model, loopback-only port.

    같이 쓰는 로컬 LLM 검증: 이미지 고정, 모델 읽기 전용, loopback 전용 포트.
    """
    llm = config["services"]["llm"]
    require("@sha256:" in llm["image"], "llm image must be pinned by digest")
    require(set(llm.get("networks") or {}) == {"backnet"}, "llm must join only backnet")
    models = [volume for volume in llm.get("volumes", []) if volume.get("target") == "/models"]
    require(
        len(models) == 1 and models[0].get("read_only", False),
        "llm must mount exactly one read-only /models volume",
    )
    ports = [(port.get("host_ip"), str(port.get("published"))) for port in llm.get("ports", [])]
    expected = [("127.0.0.1", "8081")] if published else []
    require(ports == expected, f"llm ports must be {expected}, got {ports}")


def validate_dev_ports(config: dict[str, Any]) -> None:
    """Validate that every development port is loopback-only.

    모든 개발 포트가 loopback에만 바인딩되는지 검증한다.
    """
    ports = [
        (name, port)
        for name, service in config["services"].items()
        for port in service.get("ports", [])
    ]
    require(ports, "development compose must publish loopback ports")
    public_ports = [(name, port) for name, port in ports if port.get("host_ip") != "127.0.0.1"]
    require(not public_ports, f"development ports must be loopback-only: {public_ports}")


def validate_live(config: dict[str, Any]) -> None:
    """Validate the live overlay: only Caddy is public, web is the production build.

    라이브 오버레이 검증: 공개는 Caddy뿐, web은 운영 빌드.
    """
    for name, service in config["services"].items():
        for port in service.get("ports", []):
            if name == "caddy":
                continue
            require(
                port.get("host_ip") == "127.0.0.1",
                f"live: only caddy may publish beyond loopback, {name} has {port}",
            )
    caddy_ports = {str(port.get("published")) for port in config["services"]["caddy"]["ports"]}
    require(caddy_ports == {"443"}, f"live: caddy must publish only 443 (HTTPS), got {caddy_ports}")
    web = config["services"]["web"]
    require(web["build"].get("target") == "runner", "live: web must be the production build")
    require(not web.get("volumes"), "live: production web must not mount host code")
    env = web.get("environment") or {}
    require(env.get("NODE_ENV") == "production", "live: web must run with NODE_ENV=production")


def validate_makefile() -> None:
    """Validate that server RAG targets execute inside the API container.

    서버 RAG target이 API 컨테이너 내부에서 실행되는지 검증한다.
    """
    makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
    for target, expected in EXPECTED_MAKE_COMMANDS.items():
        match = re.search(rf"(?m)^{target}:.*\n((?:\t.*\n)+)", makefile)
        require(match is not None, f"missing Makefile target: {target}")
        recipe = match.group(1)
        require(f"\t{expected}\n" in recipe, f"{target} must run through docker compose exec api")
        require("uv run dajung" not in recipe, f"{target} must not run dajung on the host")


def main() -> None:
    """Run all production, development, and operator assertions.

    운영, 개발, operator assertion을 모두 실행한다.
    """
    production = compose_config("compose.yml")
    development = compose_config("compose.yml", "compose.dev.yml")
    live = compose_config("compose.yml", "compose.live.yml")
    validate_services(production)
    validate_s25(production)
    validate_model_cache(production)
    validate_model_cache(development)
    validate_local_answer(production)
    validate_local_answer(development)
    validate_rerank(production)
    validate_rerank(development)
    validate_reranker(production)
    validate_stt(production)
    validate_reranker(development)
    validate_stt(development)
    validate_dev_ports(development)
    for check in (validate_model_cache, validate_local_answer, validate_rerank, validate_reranker):
        check(live)
    validate_live(live)
    validate_llm(production, published=False)
    validate_llm(development, published=True)
    validate_llm(live, published=True)
    validate_makefile()
    print("compose assertions passed")


if __name__ == "__main__":
    main()
