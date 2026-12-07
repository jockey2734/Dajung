"""compose.yml must hand every documented setting to the api container.

compose.yml은 문서화된 설정을 api 컨테이너에 빠짐없이 넘겨야 한다.
The api has no .env inside the container, so a setting missing from the
service environment silently falls back to its default (the exchange-rate
key did, from S30 until 2026-12-08).
컨테이너 안에는 .env가 없어서, 서비스 environment에서 빠진 설정은 조용히
기본값으로 돌아간다 (환율 키가 S30부터 2026-12-08까지 그랬다).
"""

from __future__ import annotations

import re
from pathlib import Path

import yaml

from api.app.core.config import Settings

REPO = Path(__file__).resolve().parents[2]


def _documented_settings() -> set[str]:
    fields = {f"DAJUNG_{name.upper()}" for name in Settings.model_fields}
    example = (REPO / ".env.example").read_text(encoding="utf-8")
    documented = set(re.findall(r"^(DAJUNG_[A-Z0-9_]+)=", example, flags=re.MULTILINE))
    return documented & fields


def _api_environment() -> set[str]:
    compose = yaml.safe_load((REPO / "compose.yml").read_text(encoding="utf-8"))
    return set(compose["services"]["api"]["environment"])


def test_documented_settings_reach_the_api_container() -> None:
    missing = sorted(_documented_settings() - _api_environment())
    assert missing == []


def test_exchange_rate_key_is_passed_through() -> None:
    assert "DAJUNG_KOREAEXIM_API_KEY" in _api_environment()
