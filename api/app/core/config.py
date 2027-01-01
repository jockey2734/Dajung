"""Central settings for Dajung Ark.

Dajung Ark의 중앙 설정.
Every tunable lives here — no magic numbers anywhere else (Dajung.md §8.1).
모든 조정값은 여기에만 둔다 — 다른 곳에 매직 넘버 금지 (Dajung.md §8.1).
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

# Effort levels accepted by the 5.5 models.
# 5.5 모델이 받는 effort 단계.
Effort = Literal["low", "medium", "high", "xhigh", "max"]

# Who writes chat answers: Claude over the Anthropic API or the local model.
# 채팅 답을 누가 쓰는가: Anthropic API의 Claude 또는 로컬 모델.
AnswerBackend = Literal["anthropic", "local"]


class Settings(BaseSettings):
    """Runtime configuration, loaded from env vars with the DAJUNG_ prefix.

    DAJUNG_ 접두사 환경변수에서 로드하는 런타임 설정.
    """

    model_config = SettingsConfigDict(env_prefix="DAJUNG_", env_file=".env", extra="ignore")

    # --- paths ---
    data_dir: Path = Path("data")
    # File inventory lives under data/ so the api container sees it through the
    # existing data mount; the repo root is not mounted (webapp-spec S31 follow-up).
    # 파일 목록은 data/ 아래에 둔다 — api 컨테이너는 기존 data 마운트로만 볼 수 있고
    # 레포 루트는 마운트되지 않는다 (webapp-spec S31 후속).
    csv_path: Path = Path("data/다정_파일목록.csv")
    manifest_path: Path = Path("data/.ingest_manifest.json")
    prompts_dir: Path = Path("prompts")
    upload_dir: Path = Path("data/uploads")
    # The 다정 archive: files made inside an answer (운하 2027-01-01). Live mounts
    # the 500GB disk here (compose.live.yml); the root must hold a marker file
    # (api/app/created_files.py).
    # 다정 아카이브: 답 안에서 만든 파일 (운하 2027-01-01). 라이브는 여기에 500GB
    # 디스크를 붙인다 (compose.live.yml). 뿌리에 표식 파일이 있어야 한다
    # (api/app/created_files.py).
    archive_dir: Path = Path("data/archive")
    # Club history timeline under data_dir; server-only, never committed (2026-12-12).
    # data_dir 아래 동아리 연혁 타임라인. 서버에만 있고 커밋하지 않는다 (2026-12-12).
    timeline_file: str = "timeline.yaml"
    # 명예의 전당 under data_dir; server-only, only people who agreed (2026-12-12).
    # data_dir 아래 명예의 전당. 서버에만 있고 동의한 사람만 (2026-12-12).
    hall_of_fame_file: str = "hall_of_fame.yaml"
    # PDF text backend (ADR-030): opendataloader-pdf local mode keeps tables and
    # headings; "pymupdf" is the plain-text fallback and a no-code rollback switch.
    # PDF 텍스트 백엔드 (ADR-030): opendataloader-pdf 로컬 모드는 표·제목을 살린다.
    # "pymupdf"는 평문 폴백이자 코드 변경 없는 롤백 스위치다.
    pdf_parser: Literal["odl", "pymupdf"] = "odl"
    # A page keeps ODL text only if it has at least this share of PyMuPDF's words;
    # 0.85 sent 16 of 523 real pages back to PyMuPDF (measured 2026-10-01).
    # ODL 페이지는 PyMuPDF 단어 수의 이 비율 이상일 때만 ODL 텍스트를 쓴다.
    # 0.85에서 실제 523쪽 중 16쪽이 PyMuPDF로 돌아갔다 (2026-10-01 실측).
    pdf_odl_min_word_ratio: float = 0.85
    # PyMuPDF text with at least this share of control/private-use chars is a font-decoding
    # failure and never replaces an ODL page (6 of 63 real PDFs, 2026-09-29).
    # 제어·사용자정의 문자가 이 비율 이상인 PyMuPDF 텍스트는 폰트 디코딩 실패로 보고
    # ODL 페이지를 대체하지 않는다 (실제 PDF 63건 중 6건, 2026-09-29).
    pdf_garbled_char_ratio: float = 0.05
    # PDFs with no text layer (scans) are read page by page by a local vision model
    # (ADR-030 revision, 2026-12-01); "off" keeps the old ParserEmptyError. A 1280 px
    # long side fit one page in ~1,250 prompt tokens on qwen3.5:9b (synthetic slide).
    # 텍스트 층이 없는 PDF(스캔본)는 로컬 비전 모델이 쪽마다 판독한다 (ADR-030 개정,
    # 2026-12-01). "off"면 기존처럼 ParserEmptyError. 긴 변 1280px에서 qwen3.5:9b의
    # 한 쪽 프롬프트가 약 1,250토큰이었다 (합성 슬라이드).
    pdf_ocr_backend: Literal["local", "off"] = "local"
    pdf_ocr_max_side_px: int = 1280
    # Longer scans fail instead of tying up the GPU for hours.
    # 이보다 긴 스캔본은 GPU를 몇 시간씩 붙잡지 않도록 실패로 둔다.
    pdf_ocr_max_pages: int = 60
    pdf_ocr_timeout_s: float = 120.0
    # Chat pictures (ADR-034 amendment): long side in px and one read's timeout.
    # 채팅 사진 (ADR-034 개정): 긴 변 픽셀과 판독 1회 타임아웃.
    picture_max_side_px: int = 1600
    picture_read_timeout_s: float = 60.0

    # --- anthropic ---
    anthropic_api_key: str = ""
    model_haiku: str = "claude-haiku-5-5"
    model_sonnet: str = "claude-sonnet-5-5"
    # Used from MVP2 (budget HITL) onward.
    # MVP2(예산 HITL)부터 사용한다.
    model_opus: str = "claude-opus-5-5"
    # Sonnet 5.5 effort: complex routes (handover, long multi-hit questions) vs the
    # web/plain modes. High thinks before almost every reply; low skips it on simple ones.
    # Sonnet 5.5 effort: 복합 경로(인수인계, 다건 히트 긴 질문) vs 웹·일반 모드.
    # high는 거의 매 답변 전에 생각하고, low는 단순 질문에서 생략한다.
    sonnet_effort_complex: Effort = "high"
    sonnet_effort_other: Effort = "low"
    # Server-side refusal fallback (beta) for Sonnet/Opus; off switch if the beta misbehaves.
    # Sonnet·Opus의 서버 측 거절 폴백(beta). beta에 문제가 생기면 끄는 스위치.
    anthropic_fallbacks: bool = True
    # Thinking counts toward max_tokens on the 5.5 models.
    # 5.5 모델에서는 생각도 max_tokens에 포함된다.
    max_tokens_generate: int = 4096
    max_tokens_header: int = 200
    # One scanned PDF page read by the local vision model.
    # 로컬 비전 모델이 판독하는 스캔 PDF 한 쪽.
    max_tokens_ocr: int = 2048
    # Contextual Retrieval header: hard length cap on the [맥락: …] line, and how many
    # acronyms / club terms from the source the prompt asks to keep verbatim
    # (tuned on qwen3.5:9b, 2026-11-05).
    # Contextual Retrieval 헤더: [맥락: …] 줄 길이 상한, 그리고 프롬프트가 원문 그대로
    # 쓰라고 넘기는 원문 속 영문 약어·동아리 용어 개수 (qwen3.5:9b로 조정, 2026-11-05).
    header_context_max_chars: int = 100
    header_keep_max_acronyms: int = 5
    header_keep_max_terms: int = 3
    # Document overview shown in the 자료 preview (운하 2027-01-01): the length the prompt
    # asks for, and the hard cap when the model writes more (cut back to a sentence end).
    # 자료 미리 보기에 보이는 문서 요약 (운하 2027-01-01): 프롬프트가 요청하는 길이, 그리고
    # 모델이 더 길게 썼을 때의 상한 (문장 끝까지 되돌려 자른다).
    overview_max_chars: int = 200
    overview_cut_chars: int = 300
    # Which model writes ingest headers (ADR-031): "local" = the local model,
    # "haiku" = model_haiku over the Anthropic API (set by hand only), "off" = no model.
    # ingest 헤더를 쓰는 모델 (ADR-031): "local" = 로컬 모델,
    # "haiku" = Anthropic API의 model_haiku (손으로 설정할 때만), "off" = 모델 없음.
    header_backend: Literal["local", "haiku", "off"] = "local"
    # One local header call.
    # 로컬 헤더 호출 1회 상한.
    header_timeout_s: float = 60.0
    # Stop the run once this many files in a row fail on the header backend.
    # 헤더 백엔드 오류로 연속 이만큼 파일이 실패하면 실행을 멈춘다.
    header_abort_after_failures: int = 3
    # A document with at least this many distinct 학번 or phone numbers is a roster and
    # is president only (core/pii.py, 2026-12-15).
    # 서로 다른 학번이나 전화번호가 이만큼 이상인 문서는 명단으로 보고 회장만 본다
    # (core/pii.py, 2026-12-15).
    pii_roster_threshold: int = 5
    # Research notes (tea, coffee, teaware brewing) are read-only for everyone but the
    # owner in the notes editor and uploads (운하 2026-12-16, ADR-036 amendment).
    # 연구 노트(차·커피·다구 우리기)는 노트 편집기·업로드에서 owner만 고친다
    # (운하 2026-12-16, ADR-036 개정).
    notes_locked_folders: tuple[str, ...] = ("tea", "coffee", "equipment")

    # --- local model server ---
    # One llama.cpp server runs the local model for router, answers, headers and OCR (ADR-043).
    # llama.cpp 서버 하나가 라우터·답변·헤더·OCR의 로컬 모델을 돌린다 (ADR-043).
    llama_cpp_base_url: str = "http://localhost:8081"
    # Name stored with each reply; the server runs whatever GGUF it was started with.
    # 응답마다 저장하는 이름. 서버는 시작할 때 받은 GGUF를 돌린다.
    llama_cpp_model: str = "gemma-4-26B-A4B-it-qat-UD-Q4_K_XL"

    # Room for a request that shares the llama.cpp server with another one (ADR-043).
    # llama.cpp 서버를 다른 요청과 나눠 쓸 때의 여유 (ADR-043).
    router_timeout_s: float = 40.0
    # Which model writes chat replies (answers, titles, memory): "anthropic" = the Claude
    # models above, "local" = the local model (nothing leaves the server; web search is off).
    # 채팅 응답(답변·제목·메모리)을 쓰는 모델: "anthropic" = 위 Claude 모델, "local" = 로컬
    # 모델 (서버 밖으로 나가는 것 없음, 웹 검색 꺼짐).
    answer_backend: AnswerBackend = "anthropic"
    # One local reply.
    # 로컬 응답 1회 상한.
    local_answer_timeout_s: float = 180.0
    local_answer_temperature: float = 0.3
    # Prompt cap for local replies. Each llama.cpp slot holds 16,384 tokens (compose llm), so
    # 20,000 chars leave room for the reply; a longer prompt would be refused.
    # 로컬 응답의 프롬프트 상한. llama.cpp 슬롯 하나가 16,384토큰(compose llm)이라 20,000자면
    # 답변 자리가 남는다. 더 길면 서버가 거절한다.
    local_answer_max_prompt_chars: int = 20000
    # Follow-up question chips after an answer (운하 결정 2026-12-19): local model only,
    # called after the answer is shown; a new question cancels it.
    # 답 뒤 후속 질문 칩 (운하 결정 2026-12-19): 로컬 모델만, 답이 표시된 뒤 호출하고
    # 새 질문이 오면 취소한다.
    max_tokens_followups: int = 120
    followups_timeout_s: float = 30.0
    followups_question_chars: int = 500
    followups_answer_chars: int = 1500
    followups_max: int = 3
    # Paid fallback (ADR-033): on the local backend, a 집행부 account whose local answers
    # failed this many times in a row gets Claude for paid_fallback_minutes. The same
    # window bounds how far back failures count.
    # 유료 대체 (ADR-033): 로컬 백엔드에서 집행부 계정의 로컬 답이 연속 이만큼 실패하면
    # paid_fallback_minutes 동안 Claude를 쓴다. 실패를 되돌아보는 기간도 같은 창이다.
    paid_fallback_failures: int = 2
    paid_fallback_minutes: int = 30

    # --- auth ---
    # Set via .env: DAJUNG_JWT_SECRET=$(openssl rand -hex 32). Empty = refuse to sign.
    # .env로 주입: DAJUNG_JWT_SECRET=$(openssl rand -hex 32). 비어 있으면 서명 거부.
    jwt_secret: str = ""
    # 6-month absolute expiry, no sliding renewal (SECURITY.md §3).
    # 6개월 absolute 만료, 슬라이딩 갱신 없음 (SECURITY.md §3).
    jwt_expires_days: int = 180
    bcrypt_rounds: int = 12
    # Login lockout: 5 failures within 5 min locks the email for 1 h (SECURITY.md §3).
    # 로그인 잠금: 5분 내 5회 실패 시 해당 이메일 1시간 잠금 (SECURITY.md §3).
    login_max_fails: int = 5
    login_window_s: int = 300
    login_lock_s: int = 3600
    # Per-IP request budget on auth endpoints (slowapi format).
    # 인증 엔드포인트의 IP당 요청 예산 (slowapi 형식).
    rate_limit_ip: str = "20/minute"

    # --- chat serving ---
    # Daily question budget per user (2026-07-07 decision: 20).
    # 사용자당 일일 질문 한도 (2026-07-07 결정: 20회).
    daily_chat_limit: int = 20
    # Daily questions for normal members (운하 2026-12-08, ADR-034).
    # 일반 부원의 일일 질문 수 (운하 2026-12-08, ADR-034).
    member_daily_chat_limit: int = 5
    # SSE pseudo-token chunk size in chars (whole answers re-chunked).
    # SSE 유사 토큰 조각 크기(문자) — 통째 답변을 재분할한다.
    sse_chunk_chars: int = 60
    # Citation hover text: plain text around the cited passage (운하 2026-12-13).
    # 인용 미리보기 글: 인용한 부분 둘레의 일반 글 (운하 2026-12-13).
    citation_snippet_chars: int = 160
    # An answer row still "streaming" after this many seconds will never finish: the
    # longest turn (rerank retries + a local answer + its repair) stays well under it.
    # Such a row no longer blocks its session and reads as failed (2026-12-05).
    # 이 초가 지나도 "streaming"인 답변 행은 끝나지 않는다. 가장 긴 턴(리랭크 재시도 +
    # 로컬 답변 + 수리)도 이보다 훨씬 짧다. 그런 행은 세션을 막지 않고 실패로 읽힌다
    # (2026-12-05).
    chat_turn_stale_s: int = 900
    # Health-probe timeout for qdrant and the local model.
    # qdrant·로컬 모델 헬스 프로브 타임아웃.
    health_probe_timeout_s: float = 2.0
    # Uploads are conversation attachments, not knowledge-base ingestion (S2).
    # 업로드는 대화 첨부이며 지식베이스 ingest가 아니다 (S2).
    upload_max_file_bytes: int = 20 * 1024 * 1024
    upload_max_files: int = 5
    # Members attach pictures only, fewer and smaller (ADR-034 amendment).
    # 일반 부원은 사진만, 더 적고 작게 첨부한다 (ADR-034 개정).
    upload_member_max_files: int = 3
    upload_member_max_file_bytes: int = 10 * 1024 * 1024
    attachment_max_chars: int = 12000
    # Same-session prompt context bounds (webapp-spec S24).
    # 같은 세션 프롬프트 맥락 상한 (webapp-spec S24).
    history_max_messages: int = 10
    history_message_max_chars: int = 500
    history_total_max_chars: int = 4000
    # Anthropic server-side web search cost/latency bound (webapp-spec S26).
    # Anthropic 서버측 웹 검색 비용·지연 상한 (webapp-spec S26).
    web_search_max_uses: int = 3
    # Web search through the NAVER API HUB search API, and reading the pages it finds
    # (운하 2027-01-02). Keys come from .env only: DAJUNG_NAVER_CLIENT_ID and
    # DAJUNG_NAVER_CLIENT_SECRET. Empty = no search of our own: web answers are then
    # Anthropic's, and only where that backend is on.
    # NAVER API HUB 검색 API로 하는 웹 검색과 찾은 페이지 읽기 (운하 2027-01-02). 키는
    # .env로만 주입: DAJUNG_NAVER_CLIENT_ID, DAJUNG_NAVER_CLIENT_SECRET. 비어 있으면 자체
    # 검색이 없다: 웹 답은 Anthropic이 쓰며, 그 백엔드가 켜진 곳에서만 나온다.
    naver_client_id: str = ""
    naver_client_secret: str = ""
    # Starting numbers, to be looked at again with measurements: results asked for,
    # pages read, characters kept per page, and the time and size limits of one call.
    # 처음 숫자이며 실측으로 다시 본다: 요청하는 결과 수, 읽는 페이지 수, 페이지당 남기는
    # 글자 수, 호출 한 번의 시간·크기 상한.
    web_search_results: int = 8
    web_search_timeout_s: float = 5.0
    web_pages_max: int = 3
    web_page_chars: int = 2000
    web_fetch_timeout_s: float = 6.0
    # Current weather from 기상청 초단기실황 for one fixed grid cell, 명륜 (운하
    # 2027-01-02, ADR-049). The key comes from .env only: DAJUNG_KMA_SERVICE_KEY.
    # Empty = no weather: no chip in the top bar, no weather line in answers. A reading
    # is kept for kma_cache_ttl_s at most and never past the time the next one is due; a
    # failure, or a reading that is an hour behind, for kma_retry_s.
    # 기상청 초단기실황으로 받는 지금 날씨. 격자 한 칸, 명륜 고정 (운하 2027-01-02,
    # ADR-049). 키는 .env로만 주입: DAJUNG_KMA_SERVICE_KEY. 비어 있으면 날씨가 없다: 위쪽
    # 막대의 칩도, 답의 날씨 줄도 없다. 관측값은 길어야 kma_cache_ttl_s 동안, 다음 값이 나올
    # 때를 넘기지 않고 담아 둔다. 실패했거나 한 시간 늦은 값은 kma_retry_s 동안만 담아 둔다.
    kma_service_key: str = ""
    kma_timeout_s: float = 3.0
    kma_cache_ttl_s: int = 1800
    kma_retry_s: int = 300
    web_fetch_max_bytes: int = 2_000_000
    web_fetch_max_redirects: int = 3
    # Conditional exchange-rate lookup via 한국수출입은행 오픈API (ADR-028, webapp-spec S30).
    # 한국수출입은행 오픈API 조건부 환율 조회 (ADR-028, webapp-spec S30).
    # Key comes from .env only: DAJUNG_KOREAEXIM_API_KEY. Empty = lookup reports no_key.
    # 키는 .env로만 주입: DAJUNG_KOREAEXIM_API_KEY. 비어 있으면 조회가 no_key를 보고한다.
    koreaexim_api_key: str = ""
    fx_timeout_s: float = 5.0
    # Quotes post once per business day; 1 h TTL keeps well under the 1,000/day key cap.
    # 고시는 영업일 1회라 1시간 TTL이면 키당 일 1,000회 한도에 한참 못 미친다.
    fx_cache_ttl_s: int = 3600
    # Weekday attempts (weekends skipped, uncounted) when walking back to the latest quote.
    # 10 clears a 추석-length holiday from any weekday after it (S30 2nd correction 11).
    # 최신 고시를 찾아 역행할 평일 시도 횟수 (주말은 건너뛰고 세지 않음).
    # 10이면 추석급 연휴 직후 어느 평일에 물어도 닿는다 (S30 2차 정정 11).
    fx_lookback_days: int = 10
    # Personal-use customs de minimis in USD: all origins vs US-origin (운하 확정 2026-07-26).
    # 개인 자가사용 면세 한도(USD): 일반 vs 미국발 (운하 확정 2026-07-26).
    fx_de_minimis_usd: int = 150
    fx_de_minimis_usd_us: int = 200
    # Club-basics note added to answers about the club itself (ADR-040), relative to the
    # curated notes folder. Read at answer time, so a web edit shows up at once.
    # 동아리 자체를 묻는 답에 더하는 기본 정보 노트 (ADR-040). 정리 노트 폴더 기준 경로.
    # 답할 때 읽으므로 웹에서 고치면 바로 반영된다.
    club_basics_note: str = "history/동아리_기본_정보.md"
    # Weekly user-memory batch input/output bounds (webapp-spec S6).
    # 주간 사용자 메모리 배치 입력/출력 한계 (webapp-spec S6).
    memory_input_chars: int = 30000
    memory_output_chars: int = 1000
    max_tokens_memory: int = 1000
    # Note suggestions from chats (note-suggestions design §8). Local model only.
    # 대화에서 노트 제안 (노트 제안 설계 §8). 로컬 모델만.
    suggestions_window_days: int = 7
    suggestions_max_per_run: int = 30
    suggestions_turn_chars: int = 4000
    max_tokens_suggestions: int = 600
    suggestions_timeout_s: float = 90.0
    # Dense cosine: a fact joins a curated note at or above this; gaps merge above the other.
    # dense 코사인: 사실은 이 값 이상이면 그 정리 노트에, 빈칸은 다른 값 이상이면 하나로.
    suggestions_match_min_score: float = 0.55
    suggestions_gap_similarity: float = 0.85
    # Owner system tab: warn when the newest backup or restore check is older than this.
    # owner 시스템 탭: 최신 백업·복구 점검이 이보다 오래되면 경고한다.
    backup_stale_hours: int = 48
    backup_check_stale_days: int = 8

    # --- database ---
    # Dev default only — production URL comes from .env (DAJUNG_DATABASE_URL).
    # 개발용 기본값 — 운영 URL은 .env(DAJUNG_DATABASE_URL)에서 주입한다.
    database_url: str = "postgresql+asyncpg://dajung:dajung@localhost:5432/dajung"

    # --- document graph (ADR-031) ---
    # Reviewed-list graph used as retrieval metadata; False = no graph writes at all.
    # 검색 메타데이터로 쓰는 검토 목록 그래프. False면 그래프를 전혀 쓰지 않는다.
    kg_enabled: bool = True
    # Private lists with real file paths — under data/, never committed.
    # 실제 파일 경로가 든 비공개 목록 — data/ 아래, 커밋 금지.
    kg_seeds_path: Path = Path("data/graph/seeds.yaml")
    # Cap on words kg_expand adds to the search text, and on term notes it writes.
    # kg_expand가 검색 문장에 더하는 단어 수, 그리고 쓰는 용어 메모 수의 상한.
    kg_expand_max_terms: int = 6

    # --- qdrant ---
    qdrant_url: str = "http://localhost:6333"
    qdrant_api_key: str = ""
    collection: str = "dajung"

    # --- speech input (ADR-046) ---
    # Off until the staff recordings are scored (ADR-046 decision 3). The stt service runs
    # TinyASR on the CPU on backnet; audio and text are never stored.
    # 운영진 녹음 평가 전에는 꺼 둔다 (ADR-046 결정 3). stt 서비스는 backnet에서 CPU로
    # TinyASR를 돌린다. 음성과 글은 저장하지 않는다.
    stt_enabled: bool = False
    stt_url: str = "http://stt:8080"
    # 3-7 s of speech took 0.15-0.6 s on the server (2027-01-02); past this the service
    # counts as down and the person types instead.
    # 서버에서 3~7초 말이 0.15~0.6초 걸렸다 (2027-01-02). 이 시간을 넘기면 서비스가 죽은
    # 것으로 보고 글로 입력하게 한다.
    stt_timeout_s: float = 15.0
    # Must match the service's STT_MAX_SECONDS; 60 s of 16 kHz mono 16-bit is 1.92 MB + header.
    # 서비스의 STT_MAX_SECONDS와 같아야 한다. 16kHz 모노 16비트 60초는 1.92MB + 헤더.
    stt_max_seconds: int = 60
    stt_max_bytes: int = 2_000_000
    # Conversions per account per KST day (0 = no limit; the owner has none). Not the
    # question limit: only sent questions count there. Value open (ADR-046).
    # 계정별 KST 하루 변환 수 (0 = 한도 없음, owner는 없음). 질문 한도와 별개: 거기에는
    # 보낸 질문만 센다. 값은 미정 (ADR-046).
    stt_daily_limit: int = 60
    # Members get voice input only when this is on (open question in ADR-046).
    # 이 값이 켜져야 일반 부원도 음성 입력을 쓴다 (ADR-046의 미정 질문).
    stt_members: bool = False
    # The service's caps on glossary phrases (stt/src/main.rs MAX_PHRASES, MAX_PHRASE_CHARS).
    # 서비스가 받는 용어 구절 상한 (stt/src/main.rs MAX_PHRASES, MAX_PHRASE_CHARS).
    stt_max_phrases: int = 200
    stt_max_phrase_chars: int = 40

    # --- meeting minutes (ADR-048) ---
    # Off until the page is whole: the draft step and the privacy notice come in a
    # later PR. Off = every /minutes route but the status answers 404, and the web
    # shows no menu entry.
    # 페이지가 다 될 때까지 꺼 둔다. 초안 단계와 개인정보 안내는 뒤 PR에서 온다. 꺼져
    # 있으면 상태 물음을 뺀 /minutes 경로가 모두 404이고 웹에 메뉴가 없다.
    minutes_enabled: bool = False
    # The draft is one local call in one 16,384-token slot, memo and reply together. Live
    # 2027-01-02: 7,660 characters took 109 s; 14,841 with 27 topics did not fit and failed.
    # 초안은 16,384토큰 슬롯 하나에 메모와 답이 함께 들어가는 로컬 호출 한 번이다.
    # 2027-01-02 라이브: 7,660자는 109초, 안건 27개짜리 14,841자는 다 안 들어가 실패했다.
    minutes_draft_max_chars: int = 15_000
    minutes_draft_max_tokens: int = 6_000
    minutes_draft_timeout_s: float = 420.0

    # --- embedding / rerank ---
    embed_model: str = "BAAI/bge-m3"
    rerank_model: str = "BAAI/bge-reranker-v2-m3"
    embed_batch_size: int = 16
    rerank_batch_size: int = 8
    # Where reranking runs (ADR-032): "server" = the llama.cpp reranker service on the GPU,
    # "cpu" = FlagReranker in this process. 20 candidates took 0.4-0.75 s on the GPU and
    # 43-46 s on the CPU, which sat at 95 C meanwhile (2026-12-06). "server" falls back to
    # the CPU model whenever the service fails.
    # 리랭크를 어디서 하나 (ADR-032): "server" = GPU의 llama.cpp 리랭커 서비스, "cpu" = 이
    # 프로세스 안 FlagReranker. 후보 20개에 GPU 0.4~0.75초, CPU 43~46초(그동안 CPU 95도,
    # 2026-12-06). "server"는 서비스가 실패하면 언제든 CPU 모델로 대신한다.
    rerank_backend: Literal["server", "cpu"] = "server"
    rerank_url: str = "http://reranker:8080"
    # A warm rerank takes under a second; the service's healthcheck pays the ~26 s first
    # request before it reports healthy. Past this the service counts as failed.
    # 데운 리랭크는 1초 미만이다. 시동 후 첫 요청(~26초)은 서비스 헬스체크가 미리 치른다.
    # 이 시간을 넘기면 서비스 실패로 본다.
    rerank_timeout_s: float = 30.0
    # FlagReranker's cut, in tokens: the question keeps at most 3/4 of this and the chunk
    # is cut so the pair fits. The server path cuts the same way: uncut, long chunks scored
    # up to 0.36 apart; cut alike, top scores agreed within 0.007 (2026-12-06).
    # FlagReranker의 자르기(토큰): 질문은 이 값의 3/4까지, 청크는 쌍이 이 값에 맞게 자른다.
    # 서버 경로도 똑같이 자른다: 안 자르면 긴 청크가 최대 0.36 달랐고, 같게 자르면 1위
    # 점수 차가 0.007 이내였다 (2026-12-06).
    rerank_max_tokens: int = 512
    # A chunk longer than one pair is scored in overlapping windows, each led by its context
    # header, and keeps its best window's score. Without this the reranker never read the end
    # of 40% of chunks (live 2026-12-13: 350 of 875, median 37% unread; a fridge rule at the
    # end of a 595-token chunk scored 0.003 and the answer said "no material").
    # 한 쌍보다 긴 청크는 맥락 머리말을 앞에 둔 겹치는 창으로 나눠 매기고 가장 좋은 창의
    # 점수를 쓴다. 이전에는 청크 40%의 뒷부분을 리랭커가 읽지 못했다 (2026-12-13 실측: 875개
    # 중 350개, 안 읽힌 비율 중앙값 37%. 595토큰 청크 끝의 냉장고 규칙이 0.003점이라
    # "자료 없음"으로 답했다).
    rerank_max_windows: int = 4
    rerank_window_overlap_tokens: int = 64
    # Below this many tokens of room per window, a chunk is cut once as before.
    # 창 하나에 남는 자리가 이보다 적으면 예전처럼 한 번만 잘라 매긴다.
    rerank_window_min_tokens: int = 128

    # --- retrieval tuning ---
    retrieve_limit: int = 20
    # Sources per answer. 8 since 2026-12-06: the owner asked for very detailed answers,
    # and the reranked list past 5 still held related facts.
    # 답변당 자료 수. 2026-12-06부터 8: 운하가 아주 자세한 답을 원했고, 리랭크 6위 이후에도
    # 관련 사실이 있었다.
    rerank_top_k: int = 8
    # A question that names the minutes also gets every minutes chunk the user may see,
    # up to this many (eval D-03, 2026-12-18: 16 chunks live), so wording ("예산" vs
    # "회비") cannot hide one from search (rag/minutes_question).
    # 회의록을 가리키는 질문은 볼 수 있는 회의록 청크를 이만큼까지 모두 후보에 더한다
    # (평가 D-03, 2026-12-18: 라이브 16개). "예산"과 "회비"처럼 말이 달라도 검색에서
    # 빠지지 않게 한다 (rag/minutes_question).
    minutes_max_chunks: int = 40
    # Raw material this many years older than now is labelled 옛 자료 for the answer model,
    # so a 2017 speech's Tuesday seminars and booth are not told as current (2026-12-09).
    # 지금보다 이만큼 이상 오래된 원자료는 답변 모델에 '옛 자료'로 표시한다. 2017 발표문의
    # 화요일 세미나·부스를 지금 일처럼 말하지 않게 (2026-12-09).
    stale_material_years: int = 2
    # Files listed in a "which files" answer (plan J); the rest are on the files page.
    # '어떤 파일' 답에 나열하는 파일 수 (계획 J). 나머지는 파일 화면에 있다.
    file_list_max_items: int = 20
    # Top rerank score below the floor: no answer ("관련 자료를 찾지 못했습니다").
    # Between the floor and the confident line: answer with a caution note that tells
    # the model to say what the material lacks. Measured 2026-12-05 on the live index:
    # off-topic questions <= 0.004, club questions 0.21-0.99.
    # 리랭크 1위가 하한 미만이면 답하지 않는다. 하한~확신선 사이면 "자료에 없는 부분은
    # 없다고 말하라"는 주의 문구를 붙여 답한다. 2026-12-05 실측: 무관한 질문 0.004 이하,
    # 동아리 질문 0.21~0.99.
    rerank_threshold: float = 0.2
    rerank_confident: float = 0.5
    # Retry budget after a low rerank score. A retry only runs when it searches something
    # new — a follow-up message plus the question it follows — so in practice it runs once.
    # 리랭크 점수가 낮을 때의 재시도 한도. 새로 검색할 것(후속 메시지 + 그 앞 질문)이
    # 있을 때만 재시도하므로 실제로는 한 번 돈다.
    max_retries: int = 2
    # A message this short (or one starting with 그럼·아까…) reads as a follow-up of the
    # chat's earlier question. Live 2026-12-06: "더 자세히 길게 설명해봐" (13 chars) scored
    # 0.006 alone and 0.986 searched with the question before it.
    # 이만큼 짧은 메시지(또는 그럼·아까…로 시작)는 앞 질문의 후속으로 본다. 2026-12-06
    # 실측: "더 자세히 길게 설명해봐"(13자)는 혼자 0.006, 앞 질문과 함께 0.986.
    followup_max_chars: int = 20

    # --- embedding ---
    # What runs BGE-M3. "onnx" is ONNX Runtime on the same fp32 weights: the vectors match
    # torch (cosine 1.0000000, largest single-number difference 4.41e-07 over 94 questions)
    # and it is faster on this CPU — a question 237.8ms -> 45.8ms, a chunk at indexing
    # 1,708.9ms -> 436.6ms (2027-01-02). "torch" is the FlagEmbedding path from before, and
    # also what runs when the ONNX files cannot be loaded.
    # BGE-M3를 돌리는 것. "onnx"는 같은 fp32 가중치를 ONNX Runtime으로 돌린다: 벡터가
    # torch와 일치하고(질문 94개에서 코사인 1.0000000, 가장 큰 숫자 차이 4.41e-07) 이
    # CPU에서 더 빠르다 — 질문 237.8ms -> 45.8ms, 색인 조각 1,708.9ms -> 436.6ms
    # (2027-01-02). "torch"는 이전의 FlagEmbedding 경로이고, ONNX 파일을 올리지 못할 때도
    # 이쪽으로 돈다.
    embed_backend: Literal["onnx", "torch"] = "onnx"
    # Threads ONNX Runtime uses for one text; 0 leaves it to the library. 6 is the physical
    # core count of the server: 446.7ms per chunk against 527.1ms with 12 (2027-01-02).
    # ONNX Runtime이 글 하나에 쓰는 스레드 수. 0이면 라이브러리에 맡긴다. 6은 서버의 물리
    # 코어 수다: 조각당 446.7ms, 12이면 527.1ms (2027-01-02).
    embed_onnx_threads: int = 6

    # --- chunking (chars, not tokens — 한국어 기준 근사) ---
    chunk_max_chars: int = 1600
    chunk_min_chars: int = 200
    chunk_overlap_chars: int = 300
    xlsx_row_block: int = 30


settings = Settings()
