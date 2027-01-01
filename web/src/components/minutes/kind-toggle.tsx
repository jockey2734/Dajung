"use client";

import { KINDS, KIND_LABELS } from "@/lib/minutes";
import { cn } from "@/lib/utils";
import type { MinutesKind } from "@/types/minutes";

// 정기 회의 | 긴급 회의 | 기타, in DESIGN.md's `mode-toggle` shape.
// 정기 회의 | 긴급 회의 | 기타. DESIGN.md의 `mode-toggle` 모양.
export function KindToggle({ value, onChange }: { value: MinutesKind; onChange: (kind: MinutesKind) => void }) {
  return <Segments label="회의 종류" options={KINDS.map((kind) => [kind, KIND_LABELS[kind]])} value={value} onChange={onChange} />;
}

export function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex rounded-md bg-surface p-0.5", className)}>
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          className={cn(
            "h-7 flex-1 rounded-sm px-3 text-body-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary pointer-coarse:h-10",
            option === value ? "bg-canvas font-semibold text-ink shadow-sm" : "text-mocha hover:text-ink",
          )}
          onClick={() => onChange(option)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
