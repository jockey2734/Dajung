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
EXPECTED_SERVICES = {"api", "caddy", "ollama", "postgres", "qdrant", "web"}
EXPECTED_QDRANT_TEST = [
    "CMD-SHELL",
    "bash -c ':> /dev/tcp/127.0.0.1/6333' || exit 1",
]
# The api image runs as root, so huggingface_hub caches under /root/.cache.
# api 이미지는 root로 실행되므로 huggingface_hub 캐시는 /root/.cache 아래에 생긴다.
HF_CACHE_TARGET = "/root/.cache/huggingface"
HF_CACHE_VOLUME = "hf_cache"
# One context length for every Ollama caller: a per-call num_ctx would reload the model
# (5-7 s) whenever the router and a local reply alternate. local_answer_max_prompt_chars
# is sized for it.
# 모든 Ollama 호출이 같은 컨텍스트 길이를 쓴다: 호출마다 num_ctx가 다르면 라우터와 로컬
# 응답이 번갈아 올 때마다 모델을 다시 올린다(5-7초). local_answer_max_prompt_chars가
# 이 값에 맞춰져 있다.
OLLAMA_CONTEXT_LENGTH = "16384"
ANSWER_ENV = ("DAJUNG_ANSWER_BACKEND", "DAJUNG_LOCAL_ANSWER_MODEL")
# Must match Settings.rerank_threshold / rerank_confident: compose passes these to the
# api, so a stale value here silently overrides the code default.
# Settings.rerank_threshold / rerank_confident와 같아야 한다: compose가 api에 넘기므로
# 여기 값이 낡으면 코드 기본값을 조용히 덮어쓴다.
RERANK_ENV = {"DAJUNG_RERANK_THRESHOLD": "0.2", "DAJUNG_RERANK_CONFIDENT": "0.5"}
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
    require(set(services) == EXPECTED_SERVICES, "compose must define exactly six expected services")
    missing_healthchecks = [
        name for name, service in services.items() if not service.get("healthcheck")
    ]
    require(not missing_healthchecks, f"services missing healthchecks: {missing_healthchecks}")

    port_publishers = {name for name, service in services.items() if service.get("ports")}
    require(port_publishers == {"caddy"}, "production ports must be published only by caddy")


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
    """Validate the local reply backend wiring: Ollama context and the api switch.

    로컬 응답 백엔드 배선 검증: Ollama 컨텍스트와 api 전환 설정.
    """
    services = config["services"]
    ollama_env = services["ollama"].get("environment") or {}
    require(
        ollama_env.get("OLLAMA_CONTEXT_LENGTH") == OLLAMA_CONTEXT_LENGTH,
        f"ollama must set OLLAMA_CONTEXT_LENGTH={OLLAMA_CONTEXT_LENGTH}",
    )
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
    validate_services(production)
    validate_s25(production)
    validate_model_cache(production)
    validate_model_cache(development)
    validate_local_answer(production)
    validate_local_answer(development)
    validate_rerank(production)
    validate_rerank(development)
    validate_dev_ports(development)
    validate_makefile()
    print("compose assertions passed")


if __name__ == "__main__":
    main()
