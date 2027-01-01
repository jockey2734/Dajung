"use client";

import { Loader2, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { VoicePhase } from "@/lib/use-voice-input";
import { cn } from "@/lib/utils";

// Composer icon buttons: 32px with a mouse, 44px on touch screens (DESIGN.md Touch Targets).
// 입력창 아이콘 버튼: 마우스에서는 32px, 터치 화면에서는 44px (DESIGN.md Touch Targets).
export const COMPOSER_ICON_BUTTON = "pointer-coarse:size-11";

// Tap to start, tap again to stop (no hold-to-talk: on phones it fights scrolling and
// long-press). The red square while recording is the stop button.
// 누르면 시작, 다시 누르면 끝 (누르고 있는 방식 없음: 휴대폰에서 스크롤·길게 누르기와
// 부딪친다). 녹음 중의 빨간 네모가 정지 버튼이다.
export function VoiceButton({
  phase,
  onStart,
  onStop,
  disabled = false,
}: {
  phase: VoicePhase;
  onStart: () => void;
  onStop: () => void;
  disabled?: boolean;
}) {
  const recording = phase === "recording";
  const waiting = phase === "starting" || phase === "transcribing";
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={recording ? "녹음 끝내기" : "음성으로 입력"}
      aria-pressed={recording}
      disabled={disabled || waiting}
      onClick={recording ? onStop : onStart}
      className={cn(COMPOSER_ICON_BUTTON, recording && "text-semantic-error hover:text-semantic-error")}
    >
      {waiting ? (
        <Loader2 className="size-4 animate-spin" aria-hidden />
      ) : recording ? (
        <Square className="size-3.5 fill-current" aria-hidden />
      ) : (
        <Mic className="size-4" aria-hidden />
      )}
    </Button>
  );
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Stands in for the text box while recording: the language, the time and a way out.
// 녹음하는 동안 입력칸 자리에 선다: 언어, 시간, 그리고 취소.
export function RecordingBar({
  elapsed,
  maxSeconds,
  langLabel,
  onCancel,
}: {
  elapsed: number;
  maxSeconds: number;
  langLabel: string;
  onCancel: () => void;
}) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-8 flex-1 items-center gap-2 text-body-sm text-mocha">
      <span aria-hidden className="size-2 shrink-0 animate-pulse rounded-full bg-semantic-error motion-reduce:animate-none" />
      <span className="tabular-nums">
        {clock(elapsed)} / {clock(maxSeconds)}
      </span>
      <span className="truncate text-taupe">듣는 중… {langLabel}</span>
      <button
        type="button"
        onClick={onCancel}
        className="ml-auto shrink-0 rounded-sm px-1.5 text-caption text-taupe hover:text-ink focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
      >
        취소
      </button>
    </div>
  );
}
