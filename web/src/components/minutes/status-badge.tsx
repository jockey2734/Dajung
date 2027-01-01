import { cn } from "@/lib/utils";
import type { MinutesStatus } from "@/types/minutes";

export function StatusBadge({ status }: { status: MinutesStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-micro font-semibold whitespace-nowrap",
        status === "final"
          ? "border-primary bg-primary text-primary-foreground"
          : "border-hairline-strong bg-canvas text-mocha",
      )}
    >
      {status === "final" ? "확정" : "작성 중"}
    </span>
  );
}
