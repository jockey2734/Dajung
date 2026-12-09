"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FEEDBACK_REASONS, formatReason } from "@/lib/feedback-reason";
import { cn } from "@/lib/utils";

// Optional "why 👎" box under an answer (2026-12-10). Picks and a short note go to the
// owner's 피드백 tab; skipping keeps the plain 👎.
// 답 아래 선택 "왜 👎" 상자 (2026-12-10). 고른 것과 짧은 메모는 운영자 피드백 탭으로
// 간다. 건너뛰면 👎만 남는다.
export function FeedbackReasonBox({
  onSend,
  onClose,
}: {
  onSend: (comment: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [picks, setPicks] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed" | "sent">("idle");
  const comment = formatReason(picks, note);

  function toggle(reason: string) {
    setPicks((prev) => (prev.includes(reason) ? prev.filter((p) => p !== reason) : [...prev, reason]));
  }

  async function send() {
    if (!comment) return;
    setState("sending");
    const ok = await onSend(comment);
    setState(ok ? "sent" : "failed");
    if (ok) window.setTimeout(onClose, 1500);
  }

  if (state === "sent") {
    return <p className="text-caption text-taupe">고마워요! 자료를 고칠 때 참고할게요.</p>;
  }

  return (
    <div
      role="group"
      aria-label="아쉬운 점"
      className="flex flex-col gap-2 rounded-md border border-hairline bg-surface p-3"
    >
      <p className="text-body-sm-medium text-ink">무엇이 아쉬웠나요? (선택)</p>
      <div className="flex flex-wrap gap-1.5">
        {FEEDBACK_REASONS.map((reason) => (
          <button
            key={reason}
            type="button"
            aria-pressed={picks.includes(reason)}
            onClick={() => toggle(reason)}
            className={cn(
              "min-h-8 rounded-full border px-3 text-caption-bold transition-colors",
              picks.includes(reason)
                ? "border-primary bg-primary text-primary-foreground"
                : "border-hairline-strong text-mocha hover:bg-hairline-soft",
            )}
          >
            {reason}
          </button>
        ))}
      </div>
      <input
        aria-label="아쉬운 점 메모"
        value={note}
        maxLength={300}
        placeholder="예: 정기 모임은 금요일 6시예요"
        onChange={(event) => setNote(event.target.value)}
        // 16px on phones so iPhone Safari does not zoom in.
        // 휴대폰은 16px — 아이폰 Safari가 확대하지 않게.
        className="w-full rounded-md border border-input bg-canvas px-3 py-1.5 text-base text-ink outline-none placeholder:text-taupe focus:ring-1 focus:ring-ring sm:text-body-sm"
      />
      {state === "failed" && (
        <p role="alert" className="text-caption text-semantic-error">
          보내지 못했어요. 잠시 뒤 다시 눌러 주세요.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>
          건너뛰기
        </Button>
        <Button size="sm" disabled={!comment || state === "sending"} onClick={() => void send()}>
          보내기
        </Button>
      </div>
    </div>
  );
}
