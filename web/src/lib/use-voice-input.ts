"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { RecorderError, startRecording, type Recording } from "@/lib/voice-recorder";

// Voice input for the chat box (ADR-046): ask the api whether it is on, record, send the
// WAV to /api/stt and hand the text back. The text only fills the box; the person sends.
// 채팅 입력창의 음성 입력 (ADR-046): api에 켜졌는지 묻고, 녹음하고, WAV를 /api/stt로 보내
// 글을 돌려준다. 글은 입력창만 채우고, 보내기는 사람이 한다.

export type VoiceLang = "ko" | "en";

export const VOICE_LANG_LABEL: Record<VoiceLang, string> = { ko: "한국어", en: "English" };

// The chosen language is kept in this browser only (운하 2027-01-02: no account setting).
// 고른 언어는 이 브라우저에만 기억한다 (운하 2027-01-02: 계정 설정 없음).
export const VOICE_LANG_KEY = "dajung.voiceLang";

export type VoicePhase = "idle" | "starting" | "recording" | "transcribing";

type SttStatus = {
  enabled: boolean;
  languages: string[];
  max_seconds: number;
  left_today: number | null;
};

const MESSAGES = {
  unsupported: "이 브라우저는 음성 입력을 지원하지 않습니다. 글로 입력해 주세요.",
  denied: "마이크를 쓸 수 없습니다. 브라우저 설정에서 마이크를 허용해 주세요.",
  "no-device": "마이크를 찾지 못했습니다.",
  failed: "녹음을 시작하지 못했습니다. 다시 눌러 주세요.",
  empty: "들린 말이 없습니다. 다시 말해 주세요.",
  network: "음성 인식에 닿지 못했습니다. 글로 입력해 주세요.",
} as const;

function readLang(): VoiceLang {
  try {
    return window.localStorage.getItem(VOICE_LANG_KEY) === "en" ? "en" : "ko";
  } catch {
    return "ko";
  }
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    if (body.error?.message) return body.error.message;
  } catch {
    // fall through
  }
  return MESSAGES.network;
}

export function useVoiceInput(onText: (text: string) => void) {
  const [status, setStatus] = useState<SttStatus | null>(null);
  const [lang, setLangState] = useState<VoiceLang>("ko");
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recording = useRef<Recording | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    setLangState(readLang());
    let ignore = false;
    fetch("/api/stt")
      .then(async (response) => (response.ok ? ((await response.json()) as SttStatus) : null))
      .then((data) => {
        if (!ignore && data && typeof data.enabled === "boolean") setStatus(data);
      })
      // An older api, a 403 or the network: no microphone, nothing else changes.
      // 옛 api·403·네트워크: 마이크만 없고 다른 것은 그대로.
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);

  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  // Leaving the page mid-recording releases the microphone.
  // 녹음 중에 페이지를 떠나면 마이크를 놓는다.
  useEffect(
    () => () => {
      stopTimer();
      recording.current?.cancel();
    },
    [],
  );

  const setLang = useCallback((next: VoiceLang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(VOICE_LANG_KEY, next);
    } catch {
      // private mode: keep it for this page only
    }
  }, []);

  const stop = useCallback(async () => {
    const current = recording.current;
    if (!current) return;
    recording.current = null;
    stopTimer();
    setPhase("transcribing");
    try {
      const wav = await current.stop();
      const form = new FormData();
      form.append("audio", wav, "voice.wav");
      form.append("lang", lang);
      const response = await fetch("/api/stt", { method: "POST", body: form });
      if (!response.ok) {
        setError(await errorMessage(response));
        return;
      }
      const data = (await response.json()) as { text?: string };
      const text = (data.text ?? "").trim();
      if (!text) {
        setError(MESSAGES.empty);
        return;
      }
      setStatus((s) => (s && s.left_today !== null ? { ...s, left_today: Math.max(0, s.left_today - 1) } : s));
      onTextRef.current(text);
    } catch {
      setError(MESSAGES.network);
    } finally {
      setPhase("idle");
    }
  }, [lang]);

  const start = useCallback(async () => {
    if (phase !== "idle" || !status?.enabled) return;
    setError(null);
    setPhase("starting");
    try {
      recording.current = await startRecording();
    } catch (err) {
      setPhase("idle");
      setError(err instanceof RecorderError ? MESSAGES[err.kind] : MESSAGES.failed);
      return;
    }
    setElapsed(0);
    setPhase("recording");
    const began = Date.now();
    timer.current = setInterval(() => {
      const seconds = Math.floor((Date.now() - began) / 1000);
      setElapsed(seconds);
    }, 250);
  }, [phase, status]);

  // The service takes at most max_seconds: stop there by itself.
  // 서비스는 max_seconds까지만 받는다: 그때 저절로 끝낸다.
  useEffect(() => {
    if (phase === "recording" && status && elapsed >= status.max_seconds) void stop();
  }, [elapsed, phase, status, stop]);

  const cancel = useCallback(() => {
    stopTimer();
    recording.current?.cancel();
    recording.current = null;
    setPhase("idle");
  }, []);

  return {
    available: status?.enabled === true,
    maxSeconds: status?.max_seconds ?? 60,
    leftToday: status?.left_today ?? null,
    lang,
    setLang,
    phase,
    elapsed,
    error,
    clearError: () => setError(null),
    start,
    stop,
    cancel,
  };
}

export type VoiceInput = ReturnType<typeof useVoiceInput>;
