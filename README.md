# Dajung Ark

## 한눈에 보기 · At a glance

- **문제** — 동아리 운영진은 1년마다 바뀌고, 그때마다 운영 노하우·예산 근거·인수인계 내용이 사라졌다.
- **만든 것** — 동아리 자료를 근거로 인용하며 답하는 운영진용 AI. 설계·개발·운영을 혼자 맡았다 (2026.07–, 동아리 서버에서 실제 운영 중).
- **비용** — 답변은 무료 로컬 모델(Gemma 4)이 기본이고, 로컬이 연속으로 실패할 때만 운영진 계정에 한해 30분 동안 유료 모델로 바꾼다. 창은 늘어나지 않아 비용 상한을 미리 알 수 있다 ([ADR-033](docs/ADR/ADR-033-paid-fallback.md)).
- **보안** — 문서 색인은 외부 호출 없이 서버 안에서 끝나고, 권한 밖 문서는 AI에 닿기 전에 걸러진다. 명부·영수증·사건 기록은 아예 색인하지 않는다.
- **판단 기록** — 외화 가격 질문에는 한국수출입은행 환율을 붙이고 조회에 실패하면 추정하지 않는다 ([ADR-028](docs/ADR/ADR-028-exchange-rate.md)). 이런 설계 결정은 모두 ADR로 남겼다. 다음 단계는 운영진 승인(HITL)을 거치는 예산안 작성 에이전트다.

*EN — The club's officers change every year and their know-how, budget rationale and handover notes kept disappearing. Dajung Ark answers from the club's own documents with citations; built and run solo on the club's home server. A free local model writes answers by default, and only executive accounts fall back to a paid model for a fixed 30-minute window when the local model keeps failing, so cost stays capped. Indexing never leaves the server, and restricted passages are filtered out before any model sees them.*

---

**EN** — A self-hosted knowledge & handover assistant for a university coffee/tea club ("Dajung", SKKU). Retrieval-augmented answers over the club's own documents, with a budget-drafting HITL agent planned next. Runs on a home server: indexing is fully local (parsing, scanned-page reading, context headers and embeddings never leave it), and answers are written either by the same local model (the club's own server runs this way, so nothing leaves it) or by the Anthropic API, which then receives the question, recent turns of the chat, the user's short memory note and the retrieved passages.

**KO** — 성균관대 커피·차 동아리 '다정'의 자가호스팅 지식·인수인계 어시스턴트. 동아리 자료 기반 RAG 답변을 제공하며, 다음 단계로 예산안 작성 HITL 에이전트를 붙인다. 홈서버에서 구동한다: 색인은 전부 로컬(파싱·스캔 쪽 판독·맥락 헤더·임베딩이 서버 밖으로 나가지 않음)이고, 답변은 같은 로컬 모델이 쓰거나(동아리 서버는 이렇게 돌려 아무것도 밖으로 나가지 않는다) Anthropic API가 쓴다. 후자일 때만 질문·최근 대화·사용자 메모·검색된 단락이 전달된다.

## Status · 현재 상태

**EN** — MVP1 web serving complete: SSE chat with cited RAG answers, session history context, web search for everyone (NAVER search API plus page reading, ADR-045), a three-tier admin surface (accounts, president transfer, invitations, semester rosters, document management, per-account daily question limits), an in-app usage guide, and PWA packaging. Normal club members can sign in too; their answers come only from the curated tea, coffee, equipment and club-basics notes — no other club documents ([ADR-034](docs/ADR/ADR-034-member-role.md)). Answers run on the local model by default on the club's server; when local answers keep failing for an executive account, that account gets Claude for a short window ([ADR-033](docs/ADR/ADR-033-paid-fallback.md)). The club archive is indexed with zero external calls: one local model (`gemma-4-26B-A4B-it-qat-UD-Q4_K_XL` on llama.cpp, [ADR-043](docs/ADR/ADR-043-llama-cpp-moe-model.md)) routes questions, writes the contextual-retrieval headers ([ADR-031](docs/ADR/ADR-031-local-headers-and-document-graph.md)) and reads scanned PDFs page by page ([ADR-030](docs/ADR/ADR-030-pdf-parser-opendataloader.md)). A reviewed-list document graph (other names for the same thing, newest edition of a series — ADR-031) is rebuilt after every ingest and widens the search text at question time. Next: the MVP2 budget-drafting agent with human-in-the-loop approval.

**KO** — MVP1 웹 서빙 완료: 인용 포함 RAG 답변의 SSE 채팅, 세션 히스토리 맥락, 모두가 쓰는 웹 검색(NAVER 검색 API와 페이지 읽기, ADR-045), 3계층 관리자 기능(계정·회장 이양·통과번호·학기 명단·문서 관리·계정별 하루 질문 한도), 앱 안 이용 안내, PWA 패키징. 일반 부원도 로그인할 수 있으며, 차·커피·도구·동아리 기본 정보 정리 노트로만 답을 받는다 — 그 밖의 동아리 자료는 보지 않는다([ADR-034](docs/ADR/ADR-034-member-role.md)). 동아리 서버는 답변을 로컬 모델로 돌리고, 집행부 계정의 로컬 답이 거듭 실패하면 그 계정만 잠시 Claude로 답한다([ADR-033](docs/ADR/ADR-033-paid-fallback.md)). 동아리 자료 색인은 외부 호출 0회로 끝났다: 로컬 모델 하나(llama.cpp의 `gemma-4-26B-A4B-it-qat-UD-Q4_K_XL`, [ADR-043](docs/ADR/ADR-043-llama-cpp-moe-model.md))가 질문 라우팅, Contextual Retrieval 헤더 작성([ADR-031](docs/ADR/ADR-031-local-headers-and-document-graph.md)), 스캔 PDF 쪽별 판독([ADR-030](docs/ADR/ADR-030-pdf-parser-opendataloader.md))을 맡는다. 사람이 검토한 목록 기반 문서 그래프(같은 대상의 다른 이름, 시리즈 문서의 최신 판 — ADR-031)는 ingest마다 다시 만들어지고 질문 시점에 검색 문장을 넓힌다. 다음: 운영진 승인 루프(HITL)를 갖춘 MVP2 예산안 에이전트.

## Architecture · 아키텍처

### Service topology · 서비스 토폴로지

**EN** — Only Caddy publishes a port, HTTPS 443 only (no plain HTTP); the dev overlay `compose.dev.yml` adds localhost-only ports (and keeps Caddy on localhost), the live overlay `compose.live.yml` runs the production web build behind a public Caddy, and every other service stays on the internal network. One GPU is shared by the local model (`llm`) and the reranker service. The api container has no GPU, so BGE-M3 embeddings run on its CPU inside the api process, through ONNX Runtime (weights in the `hf_cache` volume, which also holds the reranker's CPU fallback model). The reranker is a llama.cpp GPU service; if it fails, the api scores on the CPU instead ([ADR-032](docs/ADR/ADR-032-gpu-reranker-service.md)).

Outbound calls:
- **Anthropic API** — writes answers when `DAJUNG_ANSWER_BACKEND=anthropic` (the code default) or during an executive's paid-fallback window, and runs web search when the NAVER search keys are not set. It receives the question, recent chat turns, the user's memory note and the retrieved passages. With `DAJUNG_ANSWER_BACKEND=local` (the club's server) answers come from the local model.
- **NAVER search API and the pages it finds** — only on a web question, and only when `DAJUNG_NAVER_CLIENT_ID` and `DAJUNG_NAVER_CLIENT_SECRET` are set. NAVER receives the search words with contact details taken out, nothing else. The top result pages are then fetched as ordinary page requests, from public addresses only (ADR-045).
- **Korea Eximbank exchange-rate API** — only when a question needs a foreign price; sends the API key and a date, no chat text ([ADR-028](docs/ADR/ADR-028-exchange-rate.md)).
- **Hugging Face Hub** — model files when the api loads BGE-M3; no club data.
- **Let's Encrypt** — Caddy's TLS certificate when `PUBLIC_HOST` is a real domain.

**KO** — 포트는 Caddy만 공개한다(HTTPS 443만, 평문 HTTP 없음). 개발용 `compose.dev.yml`은 localhost 전용 포트를 더하고(Caddy도 localhost), 라이브용 `compose.live.yml`은 공개 Caddy 뒤에서 운영 빌드 web을 돌린다, 나머지 서비스는 내부 네트워크 전용이다. GPU 하나를 로컬 모델(`llm`)과 리랭커 서비스가 나눠 쓴다. api 컨테이너에는 GPU가 없어 BGE-M3 임베딩은 api 프로세스 안에서 CPU로, ONNX Runtime으로 돈다(가중치는 `hf_cache` 볼륨, 리랭커의 CPU 대체 모델도 여기). 리랭커는 llama.cpp GPU 서비스이며, 실패하면 api가 CPU로 점수를 낸다([ADR-032](docs/ADR/ADR-032-gpu-reranker-service.md)).

밖으로 나가는 호출:
- **Anthropic API** — `DAJUNG_ANSWER_BACKEND=anthropic`(코드 기본값)이거나 집행부 유료 대체 창일 때 답변을 쓰고, NAVER 검색 키가 없을 때는 웹 검색도 한다. 질문·최근 대화·사용자 메모·검색된 단락을 받는다. `DAJUNG_ANSWER_BACKEND=local`(동아리 서버)이면 답변은 로컬 모델이 쓴다.
- **NAVER 검색 API와 찾은 페이지** — 웹 질문일 때만, 그리고 `DAJUNG_NAVER_CLIENT_ID`·`DAJUNG_NAVER_CLIENT_SECRET`이 있을 때만. 네이버는 연락처를 뺀 검색어만 받는다. 이어서 위쪽 결과 페이지를 공개 주소에서만, 평범한 페이지 요청으로 받는다(ADR-045).
- **한국수출입은행 환율 API** — 질문에 외화 가격이 필요할 때만. API 키와 날짜만 보내고 대화 내용은 보내지 않는다([ADR-028](docs/ADR/ADR-028-exchange-rate.md)).
- **Hugging Face Hub** — api가 BGE-M3를 올릴 때 모델 파일. 동아리 자료는 보내지 않는다.
- **Let's Encrypt** — `PUBLIC_HOST`가 실제 도메인일 때 Caddy의 TLS 인증서.

```mermaid
flowchart LR
    U["Browser / PWA"] -->|"HTTPS 443"| C[Caddy]
    C --> W["Next.js web (BFF)"]
    W --> A["FastAPI api<br/>+ BGE-M3 embedder (CPU, ONNX Runtime)"]
    A --> P[(PostgreSQL)]
    A --> Q[(Qdrant)]
    subgraph GPU["one GPU"]
        O["llama.cpp · Gemma 4 26B-A4B<br/>router · ingest headers · scan OCR<br/>answers (local backend)"]
        RS["reranker · llama.cpp<br/>bge-reranker-v2-m3"]
    end
    A --> O
    A --> RS
    A -.->|"answers (anthropic backend · paid fallback)<br/>+ web search tool"| X["Anthropic API"]
    A -.->|"exchange rates"| FX["Korea Eximbank API"]
    A -.->|"model files"| HF["Hugging Face Hub"]
```

### Chat turn — overview · 채팅 턴 개요

**EN** — Each chat turn runs the LangGraph below. Every turn starts at the router: the local model gives one route per message, greetings included — no phrase list skips it and no word rule overrides its choice. A question that asks which files exist is answered from file metadata (`file_list`) before any search; otherwise `kg_expand` adds other names for the same thing from the document graph to the search text. Permission filtering cuts restricted chunks before any LLM sees them. The reranker scores the question without an opening greeting, a closing form instruction ("in two lines") or a request phrase ("tell me about"). A retry runs only when there is new search text to try (a follow-up merged with the previous question, then a standalone rewrite). When retrieval stays below the confidence threshold after that, the turn ends without an ungrounded answer: a question that asks for a pick or names nothing gets a fixed re-ask (taste, or topic); otherwise an explicit web-search offer — where the asker has no web search, a fixed "not in the club's documents" message instead. `fx_context` adds a live exchange rate when the answer needs a foreign price, and `club_basics` adds the club-basics note when the question asks about the club itself — a cut turn about the club is answered from that note alone instead of ending ([ADR-040](docs/ADR/ADR-040-club-basics-block.md)). The answer prompt ends with a closing reminder picked by code from the question: brief or detailed, plus a line for a line count, an asked year or semester, a health question, or a question about the club (only what the note says). An unclear question is searched as a knowledge question rather than re-asked, so `clarify` is no longer reached. A message the router places as `chat` (a greeting, thanks, small talk) gets a short reply with no search. A `web_query` is answered from the web where the asker has web search; elsewhere it is searched as a knowledge question. With the NAVER search keys set, everyone has it, members too: `web_search` sends the search words to the NAVER search API (the question as written, or one local-model call when it follows an earlier question; contact details are taken out), reads the top pages through an address check that refuses anything inside the server's network, and `web_generate` writes the answer from that material on the turn's backend and lists the pages it used. Without the keys, web search is Anthropic's server tool: Anthropic backend, executives only (ADR-045). The two buttons under a "not in the documents" answer are picked routes that skip the model: web search (`web_query`) and a plain answer (`chat`), each with its own disclaimer. Normal members' questions pass the router like everyone else's, but a `handover_query` result becomes `knowledge_query` for them: their searches of the club material always cover only the four curated note types, and a web-search request becomes a plain answer where our own web search is not set up. A message that asks for the answer as a file ("워드로", "PDF로", "파일로") is a `create_request`: it runs the knowledge search, `generate_document` writes the document body (from the found material, or from the request and the earlier conversation when nothing is found), and the turn saves a Word and a PDF file in the 다정 archive and answers with a file card. It works for members too, in `rag` mode only.

**KO** — 채팅 턴마다 아래 LangGraph가 실행된다. 모든 턴은 라우터에서 시작한다: 로컬 모델이 메시지마다 라우트 하나를 내고, 인사말도 마찬가지다 — 모델을 건너뛰는 문구 목록도, 모델의 선택을 덮어쓰는 낱말 규칙도 없다. 어떤 파일이 있는지 묻는 질문은 검색 전에 파일 메타데이터로 답한다(`file_list`). 그 밖에는 `kg_expand`가 문서 그래프에서 같은 대상의 다른 이름을 검색 문장에 더한다. 권한 필터가 restricted 청크를 LLM에 닿기 전에 잘라낸다. 리랭커는 앞의 인사, 끝의 형식 지시("두 줄로만")와 요청 문구("알려줘")를 뗀 질문으로 점수를 매긴다. 재시도는 새로 찾아볼 문장이 있을 때만 한다(앞 질문과 합친 후속 질문, 그다음 단독 문장 재작성). 그래도 신뢰도 임계값에 못 미치면 근거 없는 답 없이 턴을 마친다: 골라 달라는 말이나 가리키는 게 없는 질문은 고정 문구로 되묻고(취향, 또는 주제), 그 밖에는 명시적 웹 검색 제안 — 묻는 사람에게 웹 검색이 없으면 대신 '동아리 자료에 없다'는 고정 문구. 답에 외화 가격이 필요하면 `fx_context`가 실시간 환율을 더하고, 동아리 자체를 묻는 질문이면 `club_basics`가 기본 정보 노트를 더한다 — 컷 아래로 끝날 동아리 질문은 끝내지 않고 그 노트만으로 답한다([ADR-040](docs/ADR/ADR-040-club-basics-block.md)). 답변 프롬프트 끝에는 코드가 질문을 보고 고른 상기 문구가 붙는다: 짧게 또는 자세히, 그리고 줄 수·물은 연도나 학기·건강·동아리 질문(노트에 적힌 것만)이면 한 줄씩 더. 모호한 질문은 되묻지 않고 지식 질문으로 검색하므로 `clarify`에는 더 이상 닿지 않는다. 라우터가 `chat`으로 분류한 메시지(인사, 감사, 잡담)는 검색 없이 짧게 답한다. `web_query`는 묻는 사람이 웹 검색을 쓸 수 있을 때 웹에서 답하고, 그 밖에는 지식 질문으로 검색한다. NAVER 검색 키가 있으면 부원을 포함해 모두가 쓴다: `web_search`가 검색어를 NAVER 검색 API로 보내고(질문 글 그대로, 앞 질문에 이어진 질문이면 로컬 모델 호출 한 번. 연락처는 뺀다), 위쪽 페이지를 서버 내부망 주소를 거절하는 주소 검사를 거쳐 읽고, `web_generate`가 그 자료로 이번 턴의 백엔드에서 답을 쓰며 쓴 페이지를 출처로 단다. 키가 없으면 웹 검색은 Anthropic 서버 도구다: Anthropic 백엔드, 집행부만(ADR-045). '자료에 없다'는 답 아래의 두 버튼은 모델을 건너뛰는 고른 라우트다: 웹 검색(`web_query`)과 일반 답(`chat`)이고 각자 고정 디스클레이머를 단다. 일반 부원의 질문도 라우터를 지나지만 `handover_query` 결과는 `knowledge_query`로 바뀐다: 동아리 자료 검색은 늘 정리 노트 네 종류만 보고, 자체 웹 검색이 갖춰지지 않은 곳에서는 웹 검색 요청이 일반 답이 된다. 답을 파일로 달라는 말("워드로", "PDF로", "파일로")은 `create_request`다: 지식 검색을 돌리고, `generate_document`가 문서 본문을 쓴다(찾은 자료로, 찾은 게 없으면 요청과 앞 대화로). 턴은 Word와 PDF 파일을 다정 아카이브에 저장하고 파일 카드로 답한다. 부원도 쓸 수 있고, `rag` 모드에서만 된다.

```mermaid
flowchart TD
    IN["query + picked route?"] --> R["router · local Gemma 4<br/>one route per message"]
    R -->|"web_query (asker has web search)"| WS["web_search · NAVER search + page reading"]
    WS --> WG["web_generate · answer from the web material"]
    R -->|"chat · small talk, or the plain-answer button"| PG["plain_generate · no evidence"]
    R -->|"knowledge_query · handover_query · create_request"| FL{"file_list<br/>which files exist?"}
    R -.->|"unclear (no longer reached)"| CL[clarify]
    FL -->|"listing question"| CT
    FL -->|otherwise| KG["kg_expand · other names"]
    KG -->|"knowledge_query · create_request"| RK[retrieve_knowledge]
    KG -->|handover_query| RH[retrieve_handover]
    RK --> PF["permission · cut restricted"]
    RH --> PF
    PF --> RR[rerank]
    RR -.->|"low score + new search text · retry (max 2)"| RK
    RR -.->|"low score + new search text · retry (max 2)"| RH
    RR -->|"score ok"| FX["fx_context · exchange rate if needed"]
    FX --> CB["club_basics · club-basics note if asked<br/>(cut + about the club: note only)"]
    CB --> G["generate / generate_handover"]
    RR -->|"retries exhausted + low"| CB
    CB -->|"cut, not about the club"| OW["offer_web · re-ask or consent prompt<br/>(no web search: fixed message)"]
    RR -->|"create_request · with or without material"| GD["generate_document · document body"]
    GD --> CT
    G --> CT["cite · citation markers"]
    CT -.->|"create_request"| AR["save Word + PDF in the 다정 archive<br/>(the answer job, after the graph)"]
    CT --> E((END))
    CL --> E
    OW --> E
    WG --> E
    PG --> E
```

### LangGraph — nodes & state channels · 노드·상태 상세

**EN** — The same graph with every node annotated: what it reads from and writes to the shared `State` (a `TypedDict`; keys are set only when present). On the `anthropic` backend the only local-LLM calls at question time are the router, the standalone-question rewrite and the web search words of a follow-up question; on the `local` backend every model call in the turn goes to Gemma 4. `file_list`, `clarify`, `club_basics` and `offer_web` are deterministic (no LLM at all).

**KO** — 같은 그래프를 노드별로 주석화한 버전: 공유 `State`(`TypedDict`, 키는 있을 때만 설정)에서 무엇을 읽고 무엇을 쓰는지. `anthropic` 백엔드에서 질문 시점의 로컬 LLM 호출은 라우터, 단독 질문 재작성, 이어진 질문의 웹 검색어뿐이고, `local` 백엔드에서는 턴의 모든 모델 호출이 Gemma 4로 간다. `file_list`·`clarify`·`club_basics`·`offer_web`은 결정적 노드(LLM 없음)다.

```mermaid
flowchart TD
    IN["State in · 입력<br/>query · user · forced_route?<br/>+ history? · user_memory?"] --> R["router — Gemma 4 (local, no thinking), reply held to a one-key schema; forced_route skips the model<br/>(members: handover → knowledge; web_query without web search → knowledge)<br/>reads: query, history(last user q), forced_route?, previous_document?<br/>writes: route (unclear → knowledge_query), retries=0, file_format, revise"]
    R -->|web_query| WS["web_search — NAVER search API + page reading (no search keys: passes through)<br/>search words: the question as written, or one Gemma 4 call when it follows an earlier question<br/>reads: question, history<br/>writes: web_outcome (found / none / failed), web_material"]
    WS --> WG["web_generate — found: Sonnet or local Gemma 4 writes from the numbered material · none / failed: fixed message, no model<br/>(no search keys: Sonnet + web_search tool, anthropic backend only)<br/>reads: query, history, user_memory, web_outcome, web_material<br/>writes: answer(+disclaimer), citations kind:web"]
    R -->|chat| PG["plain_generate — Sonnet or local Gemma 4, no tools<br/>reads: query, history, user_memory, forced_route<br/>writes: answer (short reply when the router chose chat; +disclaimer when the button did), citations=[]"]
    R -->|"knowledge_query · handover_query · create_request"| FL["file_list — metadata only (a create request passes through)<br/>reads: query, user<br/>writes: file_list_hit, answer, reranked(listed files)"]
    R -.->|"unclear (no longer reached)"| CL["clarify — deterministic re-ask<br/>writes: answer(fixed), citations=[]"]
    FL -->|"file_list_hit"| CT
    FL -->|otherwise| KG["kg_expand — document graph, no model<br/>reads: query<br/>writes: search_query, kg_block"]
    KG -->|"knowledge_query · create_request"| RK["retrieve_knowledge — Qdrant hybrid<br/>reads: followup_query, else search_query, else query<br/>writes: candidates"]
    KG -->|handover_query| RH["retrieve_handover — Qdrant hybrid, handover doc types<br/>reads: followup_query, else search_query, else query (never filters by semester)<br/>writes: candidates"]
    RK --> PF["permission — restricted cut, owner bypass<br/>reads: candidates, user<br/>writes: candidates(filtered)"]
    RH --> PF
    PF --> RR["rerank — bge-reranker-v2-m3 (GPU llama.cpp service, CPU fallback)<br/>scores the question without greeting · form · request phrases<br/>reads: candidates, retries, route<br/>writes: reranked, route_after, retries, rerank_borderline,<br/>followup_query? · standalone_query? (next search text)"]
    RR -.->|"top < threshold ∧ new search text"| RK
    RR -.->|"top < threshold ∧ new search text"| RH
    RR -->|"top ≥ threshold"| FX["fx_context — Korea Eximbank rate when needed<br/>reads: query, reranked<br/>writes: fx_block?"]
    FX --> CB["club_basics — deterministic, ADR-040<br/>reads: question, reranked, route_after<br/>writes: reranked(+ club-basics note last, when the question asks about the club);<br/>cut turn about the club: reranked=[note], route_after=generate"]
    CB --> G["generate — local Gemma 4, or Haiku/Sonnet by complexity<br/>generate_handover — local Gemma 4 or Sonnet, + a line naming this and the last semester<br/>reads: query, question, reranked, kg_block, fx_block, rerank_borderline,<br/>history, user_memory<br/>closing reminder: brief/detail + line count · period · health · club lines<br/>writes: answer, model_used"]
    RR -->|"no new search text ∧ top < threshold"| CB
    CB -->|"cut ∧ not about the club"| OW["offer_web — deterministic<br/>pick or topic-less question: fixed re-ask (any backend)<br/>asker has web search: consent prompt, offer=web_search<br/>otherwise: fixed 'not in the documents' answer"]
    RR -->|"create_request: top ≥ threshold, or no new search text (reranked=[])"| GD["generate_document — local Gemma 4, or Haiku/Sonnet<br/>reads: query, reranked, history, user_memory, revise, previous_document?<br/>writes: answer(document body), model_used, document, document_grounded"]
    GD --> CT
    G --> CT["cite — marker mapping<br/>reads: answer, reranked<br/>writes: citations kind:doc"]
    CT --> E((END))
    CL --> E
    OW --> E
    WG --> E
    PG --> E
```

### Ingest — how a document becomes chunks · 색인 파이프라인

**EN** — `dajung ingest` runs fully on the server. Metadata comes from the archive's file list (category, semester) or the filename, and curated Markdown overrides it with YAML frontmatter; a file whose content hash matches the manifest is skipped, and a changed file has its old chunks replaced. Each chunk is embedded together with a two-line header: a metadata line (file, page or section, category, semester, and `OCR` when the text came from a scanned page) and one sentence from the local model saying what part of the document the chunk is. Failures are loud: the run refuses to start when the local model is missing, a file whose description fails is retried on the next run, and three such files in a row stop the run. Dry runs (`make dry`) parse without the GPU (no vision reading), Qdrant or the graph. `.hwp` is not parsed; converted `.hwp.txt` copies are.

**KO** — `dajung ingest`는 전부 서버 안에서 돈다. 메타데이터는 아카이브 파일 목록(분류·학기)이나 파일명에서 오고, 큐레이션 Markdown은 YAML frontmatter로 덮어쓴다. 내용 해시가 매니페스트와 같은 파일은 건너뛰고, 바뀐 파일은 옛 청크를 새것으로 바꾼다. 청크마다 두 줄 헤더와 함께 임베딩한다: 메타데이터 줄(파일·쪽/절·분류·학기, 스캔 쪽에서 읽은 본문이면 `OCR`)과, 이 청크가 문서의 어느 부분인지 로컬 모델이 쓴 한 문장. 실패는 드러나게 한다: 로컬 모델이 없으면 시작하지 않고, 문서 설명이 실패한 파일은 다음 실행에서 다시 시도하며, 그런 파일이 연속 3개면 멈춘다. dry run(`make dry`)은 GPU(비전 판독)·Qdrant·그래프 없이 파싱만 한다. `.hwp`는 파싱하지 않고 변환한 `.hwp.txt` 사본을 쓴다.

```mermaid
flowchart TD
    F["file under data/"] --> L["file list row<br/>category · semester · note"]
    L --> X{"exclude rules<br/>incidents (ADR-013) · rosters · records · receipts<br/>images · flagged in the file list · hidden · .trash · temp files"}
    X -->|skip| S((skipped))
    X --> MH{"content hash<br/>= manifest?"}
    MH -->|same| S
    MH -->|"new or changed"| P{parse}
    P -->|"docx · xlsx · pptx"| MD["MarkItDown"]
    P -->|pdf| ODL["opendataloader-pdf<br/>+ PyMuPDF page fallback"]
    ODL -->|"no text layer"| OCR["local vision OCR · Gemma 4<br/>page → PNG → text"]
    P -->|"md · txt · csv"| TXT["read as text<br/>+ YAML frontmatter (curated md)"]
    MD --> CH["chunk by format<br/>pages · slides · sections · row blocks"]
    ODL --> CH
    OCR --> CH
    TXT --> CH
    CH --> H["header · Gemma 4<br/>metadata line + doc description + chunk role, term list"]
    H --> E["BGE-M3 dense + sparse<br/>CPU (ONNX Runtime), inside the api process"]
    E --> Q[("Qdrant — the file's old chunks replaced")]
    Q --> MF["manifest — content hash saved"]
    MF -.->|"after the whole run"| KG["document graph rebuild (ADR-031), no model<br/>reviewed lists + manifest → kg_nodes · kg_edges"]
```

### Chat turn — SSE event sequence · SSE 이벤트 순서

**EN** — What the browser actually receives per turn. Every turn gets a `route` event. The `retrieving` and `generating` status steps come on turns that search — the club material, or the web: a `web_query` turn shows "웹 검색 중..." as its `retrieving` line and gets `generating` once material is found. A `chat` turn gets `routing` alone. `offer` appears on `done` only when the turn ended with the web-search consent prompt.

**KO** — 턴마다 브라우저가 실제로 받는 이벤트. `route` 이벤트는 모든 턴에 온다. `retrieving`·`generating` 단계는 검색하는 턴에 온다 — 동아리 자료, 또는 웹: `web_query` 턴은 `retrieving` 문구가 "웹 검색 중..."이고 자료를 찾으면 `generating`이 온다. `chat` 턴에는 `routing`만 온다. `offer`는 웹 검색 동의 제안으로 끝난 턴의 `done`에만 붙는다.

```mermaid
sequenceDiagram
    participant B as Browser / PWA
    participant W as Next.js BFF
    participant A as FastAPI
    participant G as LangGraph
    B->>W: POST /api/chat/stream (query, mode?, session_id?)
    W->>A: proxy + auth (JWT re-checked against DB)
    A->>A: daily limit (role or account) · member web button → plain answer (unless our own web search is set up) · Qdrant readiness (not for the two buttons)
    A->>G: astream(State)
    A-->>B: session (new session only)
    A-->>B: status xN (routing → retrieving → generating; routing alone on chat)
    A-->>B: route
    A-->>B: token xN (PII-masked chunks)
    A-->>B: citations (kind doc | web, when any)
    A-->>B: done (remaining, offer?)
    Note over A,B: on failure: error (code, message) instead of done
```

### MVP2 — budget agent with HITL · 예산 에이전트 (계획)

**EN** — *Planned, not yet implemented.* MVP2 adds a `budget_query` route and a budget subgraph that drafts semester budgets from past ledgers. The draft **always pauses on a LangGraph `interrupt`** for a human approve/edit/reject loop — budget output is never fully automated, and this is the only place interrupts are used (chat fallback stays two-turn by design).

**KO** — *계획 단계 — 미구현.* MVP2는 `budget_query` 라우트와 예산 서브그래프를 추가한다. 과거 장부 기반으로 학기 예산안을 작성하되, 초안은 **반드시 LangGraph `interrupt`로 멈춰** 운영진 승인/수정/반려 루프를 거친다 — 예산 산출은 완전 자동화하지 않으며, interrupt는 이곳에서만 쓴다(채팅 폴백은 설계상 2턴 유지).

```mermaid
flowchart TD
    R["router (MVP2: +budget_query)"] -->|budget_query| BX["extract — parse ledgers/receipts<br/>지출·정산 기록 추출"]
    BX --> BC["categorize — spend categories<br/>지출 분류"]
    BC --> BA["analyze — per-semester patterns<br/>학기별 패턴 분석"]
    BA --> BD["draft — Opus 5.5 budget proposal<br/>예산안 초안 생성"]
    BD --> HI{{"interrupt · HITL<br/>운영진 검토"}}
    HI -->|"approve · 승인"| BF["finalize — versioned budget doc<br/>확정본 기록"]
    HI -->|"edit · 수정 지시"| BD
    HI -->|"reject · 반려"| BE["end without draft<br/>초안 폐기"]
    BF --> E2((END))
    BE --> E2
```

## Stack · 스택

- Python 3.12 · uv · typer CLI · LangGraph · FastAPI · PostgreSQL 16
- Qdrant (hybrid dense + sparse, RRF) · BGE-M3 (CPU via ONNX Runtime, in the api process) / bge-reranker-v2-m3 (GPU via llama.cpp, CPU fallback — ADR-032)
- Parsers: MarkItDown (office) · opendataloader-pdf + PyMuPDF (PDF) · local vision OCR for scans
- llama.cpp `gemma-4-26B-A4B-it-qat-UD-Q4_K_XL` (router, ingest headers, scan OCR, answers on the `local` backend) · Anthropic API — Haiku 5.5 / Sonnet 5.5 answers on the `anthropic` backend and in the paid fallback (ADR-033), Opus 5.5 planned for budgets
- Korea Eximbank exchange-rate API (ADR-028) · document graph in PostgreSQL (ADR-031)
- Next.js 15 PWA · Caddy · Docker Compose

## Layout · 구조

```
api/app/    core/ ingest/ rag/ llm/ graph/ kg/ db/ routes/ schemas/ jobs/   # Python package
api/tests/                                    # pytest only — no tests in source dirs
web/                                          # Next.js 15 PWA
alembic/    prompts/    scripts/
models/     # local only, gitignored — reranker GGUF built by scripts/build_reranker_gguf.sh
data/       # local only, gitignored — real club documents
```

## Local development · 로컬 개발

```sh
uv sync
uv run dajung ingest data/      # index local documents (needs the llm service;
                                # DAJUNG_HEADER_BACKEND=off skips the model) · 로컬 문서 인덱싱
uv run dajung ask "질문"         # cited answer in terminal · 인용 포함 답변
uv run pytest                   # quality gate (external services excluded)
```

## Compose Serving · Compose 서빙

```sh
cp .env.example .env              # fill secrets and PUBLIC_HOST before production
docker compose config             # validate caddy-only public ports and env wiring
docker compose up -d --build       # run on the server after docs/SECURITY.md §5.7 gates
# put the Gemma 4 GGUF files in LLM_MODELS_DIR first · 먼저 LLM_MODELS_DIR에 Gemma 4 GGUF 파일을 둔다
scripts/build_reranker_gguf.sh     # build models/reranker GGUF once (ADR-032) · 리랭커 모델 파일 1회 생성
docker compose restart reranker    # load the new model file · 새 모델 파일 적재
make dry DIR=data/knowledge        # parse without Qdrant upserts · Qdrant 업서트 없이 파싱
make ingest DIR=data/knowledge     # index from inside the API container · API 컨테이너에서 인덱싱
make stats                         # inspect the server index · 서버 인덱스 통계
make ask Q="개완 우리는 법"        # ask through the server stack · 서버 스택으로 질문
```

**EN** — Compose bind-mounts the host `./data` directory read-write at `/app/data` in the
API container. Admin uploads, recoverable `.trash` moves, and `.ingest_manifest.json` therefore
remain on the host across API restarts. The `make` RAG commands require the Compose stack; use
the host `uv run dajung ...` commands above for local development.

**KO** — Compose는 호스트 `./data`를 API 컨테이너의 `/app/data`에 읽기·쓰기 방식으로
마운트한다. 따라서 관리자 업로드, 복구 가능한 `.trash` 이동, `.ingest_manifest.json`은
API 재시작 후에도 호스트에 남는다. `make` RAG 명령은 Compose 스택이 필요하며 로컬 개발은
위의 호스트 `uv run dajung ...` 명령을 사용한다.

### 다정 archive · 다정 아카이브

**EN** — Files made inside an answer are kept under `DAJUNG_ARCHIVE_DIR` (default `data/archive`), in `created/YYYY/MM/<id>/`. The api writes there only when the folder holds a marker file, so a missing disk cannot fill the system disk with an empty mount point. Live mounts the 500GB disk (`compose.live.yml`); make the folder and the marker once, before the first start with that mount:

**KO** — 답 안에서 만든 파일은 `DAJUNG_ARCHIVE_DIR`(기본 `data/archive`) 아래 `created/연/월/<id>/`에 둔다. api는 그 폴더에 표식 파일이 있을 때만 쓴다. 디스크가 빠졌을 때 빈 마운트 자리가 시스템 디스크를 채우지 않게 하기 위해서다. 라이브는 500GB 디스크를 붙인다(`compose.live.yml`). 그 마운트로 처음 띄우기 전에 폴더와 표식을 한 번 만든다:

```sh
mkdir -p /mnt/data500/dajung-archive && touch /mnt/data500/dajung-archive/.dajung-archive
```

### First administrator · 최초 관리자

**EN** — On a fresh database, issue one invitation and complete web signup for the initial
account. Then claim the one-time owner slot from the server shell. After that, invite the
current president and appoint that signed-up account as president. Replace the example
emails below; never record the plaintext invitation codes in files or logs. Invitation codes are per role and reusable until they expire: `--role staff` (1–14 days) for executives, `--role member` (1–30 days) for normal members (ADR-034).

**KO** — fresh DB에서는 통과번호 하나를 발급해 최초 계정의 웹 가입을 마친 뒤 서버 셸에서
1회용 owner 자리를 승격한다. 이후 현 회장을 초대해 가입을 마치고 president로 임명한다.
아래 이메일은 실제 가입 이메일로 바꾸며, 통과번호 평문은 파일이나 로그에 기록하지 않는다. 통과번호는 역할별이며 만료 전까지 여러 명이 쓸 수 있다: 집행부 `--role staff`(1–14일), 일반 부원 `--role member`(1–30일) (ADR-034).

```sh
docker compose exec api dajung invite create --role staff --note "owner"
# Complete web signup as owner@example.com. · owner@example.com으로 웹 가입 완료
docker compose exec api dajung owner claim owner@example.com
docker compose exec api dajung invite create --role staff --note "president"
# Complete web signup as president@example.com. · president@example.com으로 웹 가입 완료
docker compose exec api dajung president set president@example.com
```

## Notes · 참고

**EN** — Internal design docs and all club data are intentionally not in this repository; selected architecture decisions are published under `docs/ADR/`. Permission filtering is enforced at retrieval time and re-checked in process; the regression suite (`api/tests/test_permission.py`) gates every merge.

**KO** — 내부 설계 문서와 동아리 자료는 의도적으로 리포에 없다. 일부 아키텍처 결정은 `docs/ADR/`에 공개한다. 권한 필터링은 검색 단계에서 강제되고 프로세스 내에서 재검사되며, 회귀 테스트(`api/tests/test_permission.py`)가 모든 머지를 게이트한다.
