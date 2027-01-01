# Dajung Ark — operator shortcuts over docker compose / uv / dajung CLI.
# 다정 Ark — docker compose / uv / dajung CLI 단축 명령. 상세: ~/CLI.md
#
# Server ops need the compose stack up (make up). RAG commands run inside the
# API container; local development and quality commands use uv on the host.
# 서버 명령은 compose 기동(make up) 후 사용. RAG 명령은 API 컨테이너에서,
# 로컬 개발과 품질 명령은 호스트 uv로 실행한다.

.DEFAULT_GOAL := help
.PHONY: help up down ps logs restart models unload load invite invites revoke ingest dry ask stats \
	ingest-weekly pii-dry pii-reindex table-dry table-reindex curated-mark minutes-restrict \
	overview-dry overview-fill graph-load graph-check \
	suggestions president president-set president-history backup restore-check \
	test lint web-test check

# The live stack is compose.yml + compose.live.yml (public 443, 2026-12-09).
# LIVE=0 uses compose.yml alone (local development).
# 라이브 스택은 compose.yml + compose.live.yml (외부 443, 2026-12-09).
# LIVE=0이면 compose.yml만 쓴다 (로컬 개발).
LIVE ?= 1
DC := docker compose -f compose.yml $(if $(filter 1,$(LIVE)),-f compose.live.yml)

help: ## 명령 목록
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[1m%-17s\033[0m %s\n", $$1, $$2}'

## ── 서버 (docker compose) ────────────────────────────────────────────────

up: ## 전체 스택 기동 (.env 먼저 채울 것)
	$(DC) up -d --build

down: ## 전체 스택 중지
	$(DC) down

ps: ## 컨테이너 상태
	$(DC) ps

logs: ## 로그 팔로우 (S=서비스명 지정 가능: make logs S=api)
	$(DC) logs -f --tail=100 $(S)

restart: ## 서비스 재시작 — api 코드 pull 뒤 등: make restart [S=api]
	$(DC) restart $(or $(S),api)

models: ## 로컬 모델 이름 확인 (LIVE=1 또는 dev에서 127.0.0.1:8081)
	curl -s http://127.0.0.1:8081/v1/models

unload: ## 로컬 모델 서버 멈추기 (GPU·RAM 비움, 그동안 로컬 답변은 안 됨)
	$(DC) stop llm

load: ## 로컬 모델 서버 켜기 (준비까지 약 2분)
	$(DC) up -d --no-deps llm

## ── 통과번호 (가입 게이트, 서버에서) ─────────────────────────────────────

invite: ## 통과번호 발급: make invite ROLE=staff|member NOTE="메모" [DAYS=7] (staff 1–14일, member 1–30일)
	@test -n "$(ROLE)" || (echo 'usage: make invite ROLE=staff|member NOTE="메모" [DAYS=7]'; exit 1)
	$(DC) exec api dajung invite create --role $(ROLE) --note "$(NOTE)" --days $(or $(DAYS),7)

invites: ## 통과번호 목록·상태
	$(DC) exec api dajung invite list

revoke: ## 통과번호 폐기: make revoke ID=1a2b3c4d
	@test -n "$(ID)" || (echo 'usage: make revoke ID=<ID 앞 8자>'; exit 1)
	$(DC) exec api dajung invite revoke $(ID)

## ── RAG (서버 API 컨테이너) ──────────────────────────────────────────────

ingest: ## 인덱싱(바뀐 파일만): make ingest [DIR=data]
	$(DC) exec api dajung ingest $(or $(DIR),data)

dry: ## 인덱싱 예행연습(업서트 없음): make dry [DIR=data]
	$(DC) exec api dajung ingest $(or $(DIR),data) --dry-run

ask: ## 터미널 질문: make ask Q="개완 우리는 법" [ROUTE=auto|knowledge|handover]
	@test -n "$(Q)" || (echo 'usage: make ask Q="질문" [ROUTE=knowledge]'; exit 1)
	$(DC) exec api dajung ask "$(Q)" --route $(or $(ROUTE),auto)

stats: ## 인덱스 통계
	$(DC) exec api dajung stats

ingest-weekly: ## 주간 조건부 인덱싱을 지금 실행 (cron과 같은 스크립트)
	scripts/ingest_weekly.sh

pii-dry: ## 학번·전화·계좌가 남은 문서 수만 확인
	$(DC) exec api dajung pii-reindex --dry-run

pii-reindex: ## 학번·전화·계좌가 남은 문서만 다시 인덱싱 (가리기·명단 잠금 적용)
	$(DC) exec api dajung pii-reindex

table-dry: ## 표가 깨져 기호로 보이는 문서 수만 확인
	$(DC) exec api dajung table-reindex --dry-run

table-reindex: ## 표가 깨진 문서만 다시 인덱싱 (줄 사이에서 자르고 머리줄 되풀이)
	$(DC) exec api dajung table-reindex

curated-mark: ## data/knowledge 노트에 정리 자료 표시 (재임베딩 없음, 다시 돌려도 안전)
	$(DC) exec api dajung curated-mark

minutes-restrict: ## 회의록을 회장만 보게 표시 (재임베딩 없음, 다시 돌려도 안전)
	$(DC) exec api dajung minutes-restrict

overview-dry: ## 자료 미리 보기 요약이 없는 문서 수만 확인
	$(DC) exec api dajung overview-fill --dry-run

overview-fill: ## 요약이 없는 문서에 요약 채우기 (재임베딩 없음, 다시 돌려도 안전)
	$(DC) exec api dajung overview-fill

graph-load: ## 문서 그래프를 목록·매니페스트로 다시 만들기
	$(DC) exec api dajung graph load

graph-check: ## 문서 그래프 목록 점검
	$(DC) exec api dajung graph check

suggestions: ## 대화에서 노트 제안 — 기본은 출력만, DRY=0이면 저장: make suggestions [DAYS=7]
	$(DC) exec api dajung suggestions --days $(or $(DAYS),7) $(if $(filter 0,$(DRY)),,--dry-run)

## ── 회장 권한 (서버에서) ─────────────────────────────────────────────────

president: ## 현재 회장
	$(DC) exec api dajung president show

president-set: ## 회장 교체: make president-set EMAIL=후임@x NOTE="인계 메모"
	@test -n "$(EMAIL)" || (echo 'usage: make president-set EMAIL=<후임자 이메일> [NOTE="메모"]'; exit 1)
	$(DC) exec api dajung president set "$(EMAIL)" $(if $(NOTE),--note "$(NOTE)")

president-history: ## 회장 교체 기록
	$(DC) exec api dajung president history

## ── 백업 (호스트, cron과 같은 스크립트) ──────────────────────────────────

backup: ## 지금 백업
	scripts/backup.sh

restore-check: ## 최신 백업 복구 리허설 (일회용 프로젝트, 라이브 무관)
	scripts/restore.sh check

## ── 품질 게이트 (CI와 동일) ──────────────────────────────────────────────

test: ## 백엔드 테스트
	uv run pytest

lint: ## ruff + mypy strict
	uv run ruff check .
	uv run ruff format --check .
	uv run mypy .

web-test: ## 프론트 테스트+타입체크
	cd web && pnpm exec tsc --noEmit && pnpm test

check: lint test ## lint + test 한 번에
