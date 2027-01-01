//! Dajung speech-to-text service (ADR-046): TinyASR on the CPU, reachable only on backnet.
//!
//! POST /transcribe  {"lang": "ko"|"en", "wav_b64": "...", "phrases": ["V60", ...]}
//!   → {"text", "words": [{"text","start","end"}], "lang", "duration_s", "elapsed_ms"}
//! GET  /health      → {"ok": true, "langs": ["ko", "en"]}
//!
//! Audio and text are never written to disk or logs; the log line has length, time and language only.
//!
//! 다정 음성 인식 서비스 (ADR-046): CPU의 TinyASR, backnet에서만 닿는다.
//! 음성과 글은 디스크와 로그에 남기지 않는다. 로그 줄에는 길이·시간·언어만 적는다.

mod wav;

use std::{net::SocketAddr, path::PathBuf, sync::Arc, time::Instant};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tinyasr::Models;
use tokio::sync::Semaphore;

/// Full-context beam width; the author's benchmark uses 4.
/// 전체 문맥 패스의 빔 폭. 저자 벤치마크가 4를 쓴다.
const BEAM: usize = 4;
/// At most this many phrases of at most this many characters (the glossary, not free text).
/// 구절은 이 개수·글자 수까지 (용어집이지 자유 글이 아니다).
const MAX_PHRASES: usize = 200;
const MAX_PHRASE_CHARS: usize = 40;

struct Config {
    model_dir: PathBuf,
    threads: usize,
    max_seconds: f32,
    concurrency: usize,
    port: u16,
}

fn env_or<T: std::str::FromStr>(key: &str, default: T) -> T {
    std::env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

impl Config {
    fn from_env() -> Config {
        Config {
            model_dir: env_or("STT_MODEL_DIR", PathBuf::from("/models")),
            threads: env_or("STT_THREADS", 2),
            max_seconds: env_or("STT_MAX_SECONDS", 60.0),
            concurrency: env_or("STT_CONCURRENCY", 2),
            port: env_or("STT_PORT", 8080),
        }
    }
}

/// One loaded pack per language the app offers. `code` is the pack's own code for it.
/// 앱이 고르게 하는 언어마다 올린 팩 하나. `code`는 그 팩 안의 언어 코드다.
struct Pack {
    lang: &'static str,
    code: &'static str,
    models: Models,
}

struct AppState {
    packs: Vec<Pack>,
    gate: Semaphore,
    max_seconds: f32,
}

/// (app language, file, code in the pack). English has no pack of its own: it is in en-ru-uk.
/// (앱 언어, 파일, 팩 안 코드). 영어 단독 팩은 없고 en-ru-uk에 들어 있다.
const PACKS: [(&str, &str, &str); 2] = [("ko", "ko.tzf", "ko"), ("en", "en-ru-uk.tzf", "en")];

fn load_packs(cfg: &Config) -> Result<Vec<Pack>, String> {
    let vad = cfg.model_dir.join("silero_vad.onnx");
    PACKS
        .iter()
        .map(|&(lang, file, code)| {
            let t = Instant::now();
            let mut models = Models::load_file(cfg.model_dir.join(file), &vad).map_err(|e| format!("{file}: {e}"))?;
            models.set_threads(cfg.threads);
            eprintln!("stt: loaded {file} ({lang}) in {:.2}s", t.elapsed().as_secs_f32());
            Ok(Pack { lang, code, models })
        })
        .collect()
}

#[derive(Deserialize)]
struct TranscribeIn {
    lang: String,
    wav_b64: String,
    #[serde(default)]
    phrases: Vec<String>,
}

#[derive(Serialize)]
struct WordOut {
    text: String,
    start: f32,
    end: f32,
}

#[derive(Serialize)]
struct TranscribeOut {
    text: String,
    words: Vec<WordOut>,
    lang: String,
    duration_s: f32,
    elapsed_ms: u64,
}

struct ApiError(StatusCode, String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(serde_json::json!({ "error": self.1 }))).into_response()
    }
}

fn bad(msg: impl Into<String>) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, msg.into())
}

/// Recognized words joined into one line, as the engine marks them (`join`: no space before).
/// 엔진 표시대로 낱말을 한 줄로 잇는다 (`join`: 앞에 띄어쓰기 없음).
fn join_words(words: &[tinyasr::Word]) -> String {
    let mut text = String::new();
    for w in words {
        if !w.join && !text.is_empty() {
            text.push(' ');
        }
        text.push_str(&w.text);
    }
    text
}

fn transcribe(pack: &Pack, pcm: &[f32], phrases: &[String]) -> Result<Vec<tinyasr::Word>, String> {
    let mut tr = tinyasr::Transcription::new(&pack.models, pack.code, BEAM)?;
    if !phrases.is_empty() {
        let refs: Vec<&str> = phrases.iter().map(String::as_str).collect();
        // score <= 0 picks the engine default (1.5).
        // score <= 0이면 엔진 기본값(1.5)을 쓴다.
        tr.set_context_phrases(&refs, 0.0);
    }
    tr.push(pcm);
    tr.finish();
    Ok(tr.by_ref().flatten().collect())
}

async fn transcribe_handler(
    State(st): State<Arc<AppState>>,
    Json(req): Json<TranscribeIn>,
) -> Result<Json<TranscribeOut>, ApiError> {
    let started = Instant::now();
    let idx = st
        .packs
        .iter()
        .position(|p| p.lang == req.lang)
        .ok_or_else(|| bad(format!("unknown lang {:?}; use ko or en", req.lang)))?;
    if req.phrases.len() > MAX_PHRASES || req.phrases.iter().any(|p| p.chars().count() > MAX_PHRASE_CHARS) {
        return Err(bad(format!("phrases: at most {MAX_PHRASES}, each at most {MAX_PHRASE_CHARS} characters")));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(req.wav_b64.as_bytes())
        .map_err(|_| bad("wav_b64 is not base64"))?;
    let pcm = wav::read_pcm16_mono(&bytes, st.max_seconds).map_err(|e| bad(e.to_string()))?;
    let duration_s = pcm.len() as f32 / wav::SAMPLE_RATE as f32;

    // Wait for a free slot so the CPU the llm's MoE layers use is not flooded.
    // llm의 MoE 층이 쓰는 CPU가 넘치지 않도록 빈 자리를 기다린다.
    let _permit = st.gate.acquire().await.map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "closing".into()))?;
    let st2 = st.clone();
    let phrases = req.phrases;
    let words = tokio::task::spawn_blocking(move || transcribe(&st2.packs[idx], &pcm, &phrases))
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "recognizer crashed".into()))?
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let elapsed_ms = started.elapsed().as_millis() as u64;
    let lang = st.packs[idx].lang.to_string();
    eprintln!("stt: lang={lang} audio={duration_s:.2}s elapsed={elapsed_ms}ms words={}", words.len());
    Ok(Json(TranscribeOut {
        text: join_words(&words),
        words: words.into_iter().map(|w| WordOut { text: w.text, start: w.start, end: w.end }).collect(),
        lang,
        duration_s,
        elapsed_ms,
    }))
}

async fn health(State(st): State<Arc<AppState>>) -> Json<serde_json::Value> {
    let langs: Vec<&str> = st.packs.iter().map(|p| p.lang).collect();
    Json(serde_json::json!({ "ok": true, "langs": langs }))
}

/// `dajung-stt health`: exit 0 when the local service answers /health (the image has no curl).
/// `dajung-stt health`: 로컬 서비스가 /health에 답하면 0으로 끝난다 (이미지에 curl이 없다).
fn health_probe(port: u16) -> i32 {
    use std::io::{Read, Write};
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut s) = std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_secs(2)) else { return 1 };
    let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(2)));
    if s.write_all(b"GET /health HTTP/1.0\r\nHost: localhost\r\n\r\n").is_err() {
        return 1;
    }
    let mut buf = String::new();
    let _ = s.read_to_string(&mut buf);
    if buf.starts_with("HTTP/1.0 200") || buf.starts_with("HTTP/1.1 200") { 0 } else { 1 }
}

fn app(state: Arc<AppState>) -> Router {
    // base64 of a 60 s WAV is about 2.6 MB; leave room for the JSON around it.
    // 60초 WAV의 base64는 약 2.6MB다. 둘레 JSON 몫을 남긴다.
    Router::new()
        .route("/transcribe", post(transcribe_handler))
        .route("/health", get(health))
        .layer(DefaultBodyLimit::max(4 * 1024 * 1024))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    let cfg = Config::from_env();
    if std::env::args().nth(1).as_deref() == Some("health") {
        std::process::exit(health_probe(cfg.port));
    }
    let packs = match load_packs(&cfg) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("stt: cannot load models: {e}");
            std::process::exit(1);
        }
    };
    let state = Arc::new(AppState { packs, gate: Semaphore::new(cfg.concurrency.max(1)), max_seconds: cfg.max_seconds });
    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind");
    eprintln!("stt: listening on {addr} (threads={}, concurrency={})", cfg.threads, cfg.concurrency);
    axum::serve(listener, app(state))
        .with_graceful_shutdown(async {
            // docker stop sends SIGTERM; PID 1 ignores it unless handled.
            // docker stop은 SIGTERM을 보낸다. PID 1은 처리하지 않으면 무시한다.
            let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM");
            tokio::select! {
                _ = tokio::signal::ctrl_c() => {}
                _ = term.recv() => {}
            }
        })
        .await
        .expect("serve");
}
