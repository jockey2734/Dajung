"use client";

import { useState } from "react";
import { ChevronDown, History } from "lucide-react";

import { describeChange } from "@/lib/pantry-changes";
import { formatSaved } from "@/lib/use-info";
import { cn } from "@/lib/utils";
import type { PantryChangeOut } from "@/types/pantry";

// 변경 기록 inside the 찻장 edit window (운하 2026-12-18): folded until asked, then the
// newest changes first — when, who (account name), and what changed. Only people who can
// edit open this window, which matches who may read the history.
// 찻장 편집 창 안의 변경 기록 (운하 2026-12-18): 누를 때까지 접혀 있다가 최신 변경부터 —
// 언제, 누가(계정 이름), 무엇을 바꿨는지. 이 창은 편집할 수 있는 사람만 열고, 기록을 볼
// 수 있는 사람과 같다.
export function PantryChanges({ itemId }: { itemId: string }) {
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState<PantryChangeOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setError(null);
    try {
      const res = await fetch(`/api/pantry/${itemId}/changes`);
      if (!res.ok) throw new Error();
      setChanges(((await res.json()) as { changes: PantryChangeOut[] }).changes);
    } catch {
      setError("기록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.");
    }
  }

  return (
    <section aria-label="변경 기록" data-pantry-changes="" className="border-t border-hairline pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => void toggle()}
        className="flex w-full items-center gap-2 rounded px-1 py-1.5 text-left text-body-sm text-mocha transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <History aria-hidden className="size-4 text-taupe" />
        <span className="flex-1">변경 기록</span>
        <ChevronDown aria-hidden className={cn("size-4 text-taupe transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div aria-live="polite" className="px-1 pt-1 pb-2">
          {error ? (
            <p role="alert" className="text-body-sm text-semantic-error">
              {error}
            </p>
          ) : changes === null ? (
            <p className="text-caption text-taupe">불러오는 중…</p>
          ) : changes.length === 0 ? (
            <p className="text-caption text-taupe">아직 기록이 없습니다. 변경 기록이 생긴 뒤의 저장부터 쌓입니다.</p>
          ) : (
            <ol className="flex flex-col divide-y divide-hairline">
              {changes.map((change) => (
                <li key={change.id} data-change={change.action} className="flex flex-col gap-0.5 py-2">
                  <p className="text-caption text-taupe tabular-nums">
                    <time dateTime={change.changed_at}>{formatSaved(change.changed_at)}</time> ·{" "}
                    {change.changed_by.name}
                  </p>
                  <p className="text-body-sm text-ink text-pretty">{describeChange(change).join(" · ")}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
