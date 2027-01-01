import { CircleAlert, Quote } from "lucide-react";
import type { MemoLine } from "@/lib/minutes";
import { cn } from "@/lib/utils";
import type { MinutesLine } from "@/types/minutes";

const CHIP =
  "inline-flex h-6 shrink-0 items-center gap-1 self-start rounded-full px-2 text-caption whitespace-nowrap max-sm:mb-2 sm:mt-1";

// Where a drafted row came from (plan §5.7). `lines` is null when the row has no memo source.
// 초안 줄이 어디서 왔는지 (기획안 §5.7). 메모 근거가 없는 줄이면 `lines`가 null이다.
export function EvidenceChip({
  row,
  name,
  lines,
  onShow,
}: {
  row: MinutesLine;
  name: string;
  lines: MemoLine[] | null;
  onShow: (lines: MemoLine[]) => void;
}) {
  if (lines === null) {
    // Only for a row the draft wrote; a person's own row needs no source.
    // 초안이 쓴 줄에만. 사람이 쓴 줄에는 근거가 필요 없다.
    if (!row.by_ai) return null;
    return (
      <span
        title="원문에서 근거를 찾지 못했어요. 맞는지 확인해 주세요."
        className={cn(CHIP, "bg-semantic-error-soft text-ink")}
      >
        <CircleAlert aria-hidden className="size-3.5 text-semantic-error" />
        근거 없음
      </span>
    );
  }
  if (lines.length === 0) {
    return (
      <span title="근거였던 메모 줄이 고쳐졌거나 지워졌어요." className={cn(CHIP, "bg-surface text-mocha")}>
        메모가 바뀜
      </span>
    );
  }
  return (
    // Small to the eye, 44px to a finger: the area around it presses it too.
    // 보기에는 작고 손가락에는 44px이다. 둘레를 눌러도 눌린다.
    <button
      type="button"
      aria-label={`${name} 근거 보기`}
      title={lines.map((line) => line.text).join("\n")}
      className={cn(
        CHIP,
        "bg-primary-soft text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5",
      )}
      onClick={() => onShow(lines)}
    >
      <Quote aria-hidden className="size-3" />
      메모
    </button>
  );
}
