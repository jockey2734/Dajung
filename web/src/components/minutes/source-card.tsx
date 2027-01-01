"use client";

import { Lock } from "lucide-react";
import { GrowingTextarea } from "@/components/minutes/growing-textarea";
import { MAX } from "@/lib/minutes";
import { cn } from "@/lib/utils";

// 원문: the memo for now; the transcript and audio join it later (plan §5.6). The api sends
// it only to accounts linked on that semester's roster.
// 원문: 지금은 메모. 전사문과 음성은 뒤에 들어온다 (기획안 §5.6). api는 그 학기 명단에 연결된
// 계정에만 보낸다.
export function SourceCard({
  canSee,
  semester,
  memo,
  onChange,
  className,
}: {
  canSee: boolean;
  semester: string;
  memo: string;
  onChange: (memo: string) => void;
  className?: string;
}) {
  if (!canSee) {
    return (
      <section aria-label="원문" className={cn("rounded-lg border border-card-border bg-canvas px-4 py-3", className)}>
        <p className="flex items-start gap-2 text-body-sm text-mocha">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            원문은 {semester}학기 집행부만 볼 수 있어요. 그 학기 집행부인데 이 글이 보이면 명단에 계정이
            연결되지 않은 거예요. 운영자에게 알려 주세요.
          </span>
        </p>
      </section>
    );
  }
  return (
    <section
      aria-labelledby="minutes-source-title"
      className={cn("flex-col overflow-hidden rounded-lg border border-card-border bg-canvas", className)}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 border-b border-hairline px-4 py-3 sm:px-5">
        <h2 id="minutes-source-title" className="font-sans text-heading-4 font-semibold text-ink">
          원문
        </h2>
        <p className="text-caption text-mocha">회의 중에 적은 메모</p>
      </div>
      <p className="flex items-center gap-2 border-b border-hairline bg-surface px-4 py-2 text-caption text-mocha sm:px-5">
        <Lock aria-hidden className="size-3.5 shrink-0" />
        원문은 {semester}학기 집행부만 볼 수 있어요.
      </p>
      <div className="max-h-[70dvh] overflow-y-auto focus-within:bg-surface/40">
        <GrowingTextarea
          aria-label="회의 메모"
          value={memo}
          maxLength={MAX.memo}
          spellCheck={false}
          placeholder="회의 중에 적은 글을 붙여 넣어 주세요. 짧은 메모여도 돼요."
          className="min-h-72 px-4 py-3 text-body-sm leading-relaxed text-ink placeholder:text-mocha sm:px-5"
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </section>
  );
}
