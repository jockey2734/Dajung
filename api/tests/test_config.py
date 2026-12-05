"""Settings defaults and env-override behavior.

설정 기본값과 환경변수 오버라이드 동작.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from pydantic import ValidationError

from api.app.core.config import Settings


def test_defaults_match_spec() -> None:
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.model_haiku == "claude-haiku-5-5"
    assert s.model_sonnet == "claude-sonnet-5-5"
    assert s.model_opus == "claude-opus-5-5"
    # Router and ingest headers share one local model — no GPU swaps (ADR-031).
    # 라우터와 ingest 헤더가 로컬 모델 하나를 같이 쓴다 — GPU 교체 없음 (ADR-031).
    assert s.router_model == "qwen3.5:9b"
    # Thinking counts toward max_tokens on the 5.5 models.
    # 5.5 모델에서는 생각도 max_tokens에 포함된다.
    assert s.max_tokens_generate == 4096
    assert s.sonnet_effort_complex == "high"
    assert s.sonnet_effort_other == "low"
    assert s.anthropic_fallbacks is True
    # Floor below which nothing is answered; off-topic questions scored <= 0.004 (2026-12-05).
    # 이 아래면 답하지 않는 하한. 무관한 질문은 0.004 이하였다 (2026-12-05 실측).
    assert s.rerank_threshold == 0.2
    assert s.rerank_confident == 0.5
    # An answer row still "streaming" after this long will never finish (2026-12-05).
    # 이만큼 지나도 "streaming"인 답변 행은 끝나지 않는다 (2026-12-05).
    assert s.chat_turn_stale_s == 900
    assert s.retrieve_limit == 20
    assert s.rerank_top_k == 5
    assert s.max_retries == 2
    assert s.chunk_max_chars == 1600
    assert s.history_max_messages == 10
    assert s.history_message_max_chars == 500
    assert s.history_total_max_chars == 4000
    assert s.web_search_max_uses == 3
    assert s.fx_timeout_s == 5.0
    assert s.fx_cache_ttl_s == 3600
    assert s.fx_lookback_days == 10
    # Under data/ so the api container reaches it through the data mount.
    # api 컨테이너가 data 마운트로 닿도록 data/ 아래.
    assert s.csv_path == Path("data/다정_파일목록.csv")
    assert s.fx_de_minimis_usd == 150
    assert s.fx_de_minimis_usd_us == 200
    # PDF extraction backend and per-page fallback (ADR-030).
    # PDF 추출 백엔드와 페이지 단위 폴백 (ADR-030).
    assert s.pdf_parser == "odl"
    assert s.pdf_odl_min_word_ratio == 0.85
    assert s.pdf_garbled_char_ratio == 0.05
    # Ingest headers run on the local model by default (ADR-031).
    # ingest 헤더는 기본으로 로컬 모델이 쓴다 (ADR-031).
    assert s.header_backend == "local"
    assert s.header_model == "qwen3.5:9b"
    assert s.header_timeout_s == 60.0
    assert s.header_abort_after_failures == 3
    # Text-less PDFs are read page by page with the local vision model (ADR-030 revision).
    # 텍스트 없는 PDF는 로컬 비전 모델이 쪽마다 판독한다 (ADR-030 개정).
    assert s.pdf_ocr_backend == "local"
    assert s.pdf_ocr_model == "qwen3.5:9b"
    assert s.pdf_ocr_max_side_px == 1280
    assert s.pdf_ocr_max_pages == 60
    assert s.pdf_ocr_timeout_s == 120.0
    assert s.max_tokens_ocr == 2048
    # Document graph metadata (ADR-031); the real lists stay under data/ (never committed).
    # 문서 그래프 메타데이터 (ADR-031). 실제 목록은 data/ 아래(커밋 금지)에 둔다.
    assert s.kg_enabled is True
    assert s.kg_seeds_path == Path("data/graph/seeds.yaml")
    assert s.kg_expand_max_terms == 6


def test_env_prefix_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DAJUNG_RERANK_THRESHOLD", "0.7")
    monkeypatch.setenv("DAJUNG_COLLECTION", "dajung_test")
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.rerank_threshold == 0.7
    assert s.collection == "dajung_test"


def test_secrets_default_empty() -> None:
    # Keys must come from env only — empty by default, never hardcoded.
    # 키는 환경변수로만 — 기본값은 빈 문자열, 하드코딩 금지.
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.anthropic_api_key == ""
    assert s.qdrant_api_key == ""
    assert s.koreaexim_api_key == ""


def test_pdf_parser_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DAJUNG_PDF_PARSER", "pymupdf")
    assert Settings(_env_file=None).pdf_parser == "pymupdf"  # type: ignore[call-arg]


def test_header_backend_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DAJUNG_HEADER_BACKEND", "off")
    monkeypatch.setenv("DAJUNG_HEADER_MODEL", "qwen3.5:4b")
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.header_backend == "off"
    assert s.header_model == "qwen3.5:4b"


def test_header_backend_rejects_unknown_value(monkeypatch: pytest.MonkeyPatch) -> None:
    # A typo must stop startup, not silently pick a backend.
    # 오타는 백엔드를 조용히 고르지 않고 시작을 막아야 한다.
    monkeypatch.setenv("DAJUNG_HEADER_BACKEND", "gpt")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)  # type: ignore[call-arg]


def test_kg_can_be_turned_off_by_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DAJUNG_KG_ENABLED", "false")
    assert Settings(_env_file=None).kg_enabled is False  # type: ignore[call-arg]


def test_answer_backend_defaults_to_anthropic() -> None:
    # The local switch is opt-in; docs keep Claude as the answer model.
    # 로컬 전환은 직접 켤 때만. 문서상 답변 모델은 Claude다.
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.answer_backend == "anthropic"
    assert s.local_answer_model == "qwen3.5:9b"
    assert s.local_answer_timeout_s == 180.0
    assert s.local_answer_temperature == 0.3
    assert s.local_answer_max_prompt_chars == 20000


def test_answer_backend_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DAJUNG_ANSWER_BACKEND", "local")
    monkeypatch.setenv("DAJUNG_LOCAL_ANSWER_MODEL", "qwen3.5:4b")
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.answer_backend == "local"
    assert s.local_answer_model == "qwen3.5:4b"


def test_answer_backend_rejects_unknown_value(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DAJUNG_ANSWER_BACKEND", "qwen")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)  # type: ignore[call-arg]
