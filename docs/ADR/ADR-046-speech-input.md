# ADR-046: 음성 입력은 서버 안의 STT 서비스로 받고, 1차 후보는 TinyASR 한국어 팩(CPU)이다

**상태:** 제안 (2027-01-02) · 요청 운하(2027-01-02 03:48 "음성인식모델 이식할 계획이야", 03:50 "모델은 더 찾아봐 … ADR로 남겨야지 당연히") · 작성 Windows 에이전트(Perplexity Computer) · 구현 없음

## 배경

- 채팅은 글로만 받는다. 음성 관련 코드는 없다.
- GPU는 RTX 2070 SUPER 8GB 하나이고, 2027-01-02 03:5x 실측으로 6,418MiB를 쓴다(llm 5,916MiB, reranker 478MiB). 남은 VRAM은 약 1.7GB다. llm의 KV 캐시가 늘면 더 줄어든다.
- 서버 CPU는 12코어, RAM 30GB(가용 약 13GB). api 컨테이너에는 GPU가 없고 BGE-M3가 CPU에서 돈다.
- 원칙: 색인과 동아리 서버의 답은 서버 밖으로 나가지 않는다. 음성도 같은 원칙을 따른다.

## 후보 (2027-01-02 조사)

한국어 수치는 출처마다 기준(정규화·데이터셋)이 달라 서로 직접 비교할 수 없다. 독립 측정은 seastar105 벤치(AI Hub 포함 8개 셋 평균 CER, 30초 이하 발화)가 유일하다.

| 모델 | 크기·자원 | 한국어 CER | 라이선스 | 메모 |
|---|---|---|---|---|
| TinyASR `ko` 팩 (Telegram, 2026-12-17) | 36MiB, RAM 약 120MiB, CPU | FLEURS 5.51 · CV17 5.06 · Zeroth 5.68 (저자 측정) | Apache-2.0 (12-29 변경) | VAD·구두점·단어 시각 포함, 스트리밍 + 2차 패스. sherpa-onnx int8 내보내기 있음. 독립 한국어 측정은 10클립 수준 |
| whisper-large-v3-turbo | 약 1.6GB(fp16), 양자화 시 더 작음 | 독립 평균 9.36 | MIT | GPU에 넣으면 남은 VRAM을 거의 다 씀 |
| whisper-large-v3 | 약 3.1GB | 독립 평균 7.83 | Apache-2.0 | GPU 불가, CPU는 느림 |
| seastar105/whisper-medium-komixv2 | medium 크기 | 독립 평균 7.05 | 모델 카드 확인 필요 | 한국어 파인튜닝, 콜센터·구어에 강함 |
| Qwen3-ASR 0.6B / 1.7B | 0.6B / 1.7B | 독립 평균 17.29 / 9.78 | Apache-2.0 | 0.6B는 콜센터 59.62로 약함 |
| SenseVoiceSmall | 작음, 매우 빠름 | 독립 평균 12.72 | 모델 카드 확인 필요 | |
| Cohere Transcribe 2 / Nano (2026-12-07) | 2B / 450M | FLEURS 2.28 (2B, 자체 보고) | Apache-2.0 | 한국어 독립 측정 없음. 이전판(03-2026)은 독립 평균 15.97 |

제외: Kanana-2-audio-encoder(인코더만, 단독 STT 아님), Raon-Speech-9B(독립 평균 6.44이지만 8GB GPU에 못 들어감), Nemotron 3.5 Transcribe 30B-A4B(크기).

## 결정 (제안)

1. **별도 `stt` 서비스**를 backnet에만 둔다. 포트를 공개하지 않고 음성은 서버 밖으로 나가지 않는다(리랭커 ADR-032와 같은 모양).
2. **1차 후보는 TinyASR `ko` 팩을 CPU로** 돌린다. VRAM을 쓰지 않아 llm·reranker와 다투지 않는다. **영어 팩(`en-ru-uk`, 영어 단독 팩은 없음, `language='en'` 고정)도 같이 띄우고 사용자가 고른다**: 입력창 아래 줄의 `음성 한국어 ▾` 메뉴(한국어/English), 기본은 한국어, 고른 값은 그 브라우저에만 기억한다(2027-01-02 개정: 계정 기억과 `users.stt_language` 마이그레이션은 하지 않는다 — 기본이 한국어라 바꾸는 사람이 적고, '한/EN'만으로는 무엇의 언어인지 안 읽혀 '음성'을 붙인 메뉴로 바꿨다. 녹음 줄에도 언어를 띄운다. 입력창 아이콘 버튼은 터치 44px). 두 팩을 띄워도 RAM 약 250MiB다. 자동 언어 판별(tinylid)은 짧은 발화에서 약해 쓰지 않는다. 한 문장 안의 한영 혼용은 언어 메뉴로 풀지 않는다 — 한국어 팩 + 용어집 치환/Gemma 교정(결정 6)으로 푼다.
실행은 **Rust로 쓴 `stt` 서비스**(원본 tinyasr 크레이트를 직접 씀, Apache-2.0, GPL 바인딩 없음)다. 리랭커처럼 backnet 전용 컨테이너이고 api가 HTTP로 부른다. Python 이미지에 Rust 도구를 넣지 않는다. 용어 가중치는 엔진의 `set_context_phrases`로 준다(용어집에서 뽑은 구절). sherpa-onnx 길은 릴리스에 없고 greedy만 돼 택하지 않는다. 상세는 `docs/plans/Dajung_stt_plan.md`.
3. **켜기 전에 동아리 말로 비교한다.** 구현은 먼저 머지하되 `DAJUNG_STT_ENABLED=false`로 둔다(2027-01-02 04:17 운하 "구현을 우선으로"). 녹음은 현 운영진이 한다(계획서 §7). TinyASR, whisper-medium-komixv2, whisper-large-v3-turbo(양자화) 셋을 같은 녹음으로 잰다. 녹음은 차·원두 이름, 학기 표현("26-2"), 부서 이름이 든 질문 30개 이상(한영 혼용 질문 포함) + 영어 팩용 전부 영어인 질문 10개. 모델마다 세 조건으로 잰다: ASR만, ASR + 용어집 치환(`prompts/terms.yaml`, 모델 호출 없음), ASR + Gemma 교정(결정 6). CER(공백 제거), 5초 발화 처리 시간(교정 포함), 그 글로 검색했을 때 top-1 근거가 맞는지를 적는다.
4. **흐름**: 브라우저 녹음(AudioWorklet, 16kHz 모노 PCM → WAV, 60초·2MB 상한) → web BFF → api `/stt` → `stt` 서비스 → 받은 글을 입력창에 채운다. 바로 보내지 않고 사용자가 확인하고 보낸다.
5. **녹음은 저장하지 않는다.** 글로 바꾼 뒤 버린다. 질문 한도는 보낸 글에만 센다.
6. **후처리 교정(선택 단계)**: ASR 글을 로컬 Gemma 4에 한 번 보내 고친다. 목적은 고유명사(차·원두·도구 이름), 한영 혼용(음차된 영어를 영어로), 숫자·학기 표기("이십육 다시 이" → "26-2")다. 프롬프트에 용어집을 넣고 "틀린 곳만 고치고 문장을 다시 쓰지 않는다"로 묶는다. 코드가 원문과 교정본의 편집 거리를 재서 기준을 넘으면 교정본을 버리고 원문을 쓴다. 교정 호출은 채팅과 같은 llama.cpp 슬롯을 쓰므로 실패·시간 초과 시 원문으로 넘어간다. 결정 3의 비교에서 용어집 치환보다 나을 때만 켠다.

## 정할 것 (운하 확인 필요)

- 비교에서 TinyASR와 whisper 쪽의 CER 차이가 얼마면 TinyASR를 버릴지 (예: 2%p).
- Gemma 교정을 켤지, 켠다면 편집 거리 상한과 시간 상한을 얼마로 둘지 (채팅 답변 슬롯과 부딪치는 비용 포함).
- 일반 부원에게도 음성 입력을 열지.
- 개인정보 안내에 "음성은 서버에서 글로 바꾼 뒤 저장하지 않는다" 문장을 더하고 다시 동의를 받을지.

## 한계

- 표의 수치는 모두 남이 잰 것이다. 이 서버와 동아리 말로는 아무것도 재지 않았다.
- TinyASR는 나온 지 보름 남짓이다. 긴 음성에서 낱말을 빠뜨린 보고(네덜란드어)와 짧은 음성의 언어 판별 정확도 70% 보고가 있다. 한국어 팩을 고정하면 언어 판별은 쓰지 않는다.
- 남은 VRAM 1.7GB는 한 시점의 측정이다.
- Gemma 교정은 맞는 말을 바꾸거나 질문 뜻을 바꿀 수 있다(과교정). 교정 한 번의 지연은 재지 않았다.
- 용어 가중치: 원본 엔진에 `Transcription::set_context_phrases`(구절 목록, 기본 점수 1.5)가 있다. 효과는 재지 않았다. sherpa-onnx 길에서는 안 된다(greedy만).
- 소스 빌드 시험(2027-01-02, 커밋 82df8aa, cargo 1.101): 빌드 21초, 실행 파일 1.5MB, RSS 72MiB, 모델 올리기 0.2~0.3초. 같은 4문장 0.083~0.382초(threads=4), 0.156~0.597초(threads=2), 글은 PyPI와 같음. `target-cpu=native`는 차이 없음.
- 서버 시험(2027-01-02): PyPI `tinyasr` 0.3.0, `ko` 팩, threads=4, 낭독 4문장(3~6초) 0.070~0.229초, CER 0.00%, RSS 141MiB, llm 유휴. 낭독 4개라 정확도 근거는 아니다.

## 참고

- TinyASR 모델 카드: https://huggingface.co/TelegramMessenger/TinyASR
- TinyASR sherpa-onnx 문서: https://k2-fsa.github.io/sherpa/onnx/tiny-asr/index.html
- TinyASR 한국어 정리: https://localai.co.kr/en/guides/tinyasr-korean-local-guide
- TinyASR vs Whisper 한계 보고: https://www.orcarouter.ai/blog/tinyasr-vs-whisper-large-v3-turbo
- 한국어 독립 벤치: https://github.com/seastar105/oss-asr-korean-benchmark
- Cohere Transcribe 2 한국어: https://news.molroo.com/en/posts/2026-12-cohere-transcribe-2-open-weights-korean
- 카카오 Kanana-2-audio-encoder: https://www.kakaocorp.com/page/detail/12215?lang=ENG

## 개정 (2027-01-02 05:1x)

일반 부원에게도 연다. compose가 `DAJUNG_STT_MEMBERS`(기본 true)와 `DAJUNG_STT_DAILY_LIMIT`(기본 60)를 api에 넘긴다. 전에는 compose가 이 둘을 넘기지 않아 `.env`에 적어도 먹지 않았다. 운영진만 쓰게 되돌리려면 `.env`에 `DAJUNG_STT_MEMBERS=false`.
