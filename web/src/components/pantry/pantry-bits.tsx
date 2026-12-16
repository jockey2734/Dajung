"use client";

import { useState } from "react";
import { CupSoda, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { KIND_LABELS } from "@/lib/pantry-view";
import { cn } from "@/lib/utils";
import type { PantryKind, PantryRemainingPct } from "@/types/pantry";

// Small pieces shared by the 찻장 table (desktop) and cards (phone).
// 찻장 표(데스크톱)와 카드(휴대폰)가 같이 쓰는 작은 조각들.

const SEGMENTS = [1, 2, 3, 4] as const;

// The open pack in 4 steps of 25% (0% = all empty). Amber at 25% or below so a
// pack running out shows at a glance; the 부족 tag stays for the last pack only
// (운하 2026-12-13).
// 연 봉지가 25% 이하면 주황 — 곧 떨어질 봉지가 한눈에 보인다. 부족 글자는 마지막
// 봉지에만 (운하 2026-12-13).
// The open pack in 4 steps of 25% (0% = all empty). With onChange each step is a
// button: hover previews, a click sets it, and clicking the top filled step again
// drops one step, so 25% → 0% is one click (운하 2026-12-13).
// 연 봉지를 25%씩 4칸으로 (0% = 모두 빈칸). onChange가 있으면 칸마다 버튼:
// 올리면 미리 보기, 누르면 그 값, 맨 위 찬 칸을 다시 누르면 한 칸 내림 — 25% → 0%도
// 한 번에 (운하 2026-12-13).
export function RemainingGauge({
  pct,
  name,
  onChange,
}: {
  pct: PantryRemainingPct;
  name: string;
  onChange?: (pct: PantryRemainingPct) => void;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? pct;
  const fill = preview !== null ? "bg-primary/55" : pct <= 25 ? "bg-amber-dot" : "bg-primary";

  if (!onChange) {
    return (
      <span role="img" aria-label={`남은 양 ${pct}%`} className="flex gap-0.5">
        {SEGMENTS.map((i) => (
          <span key={i} className={cn("h-2.5 w-5 rounded-sm", i * 25 <= pct ? fill : "bg-muted-token/60")} />
        ))}
      </span>
    );
  }

  return (
    <span role="group" aria-label={`${name} 남은 양`} className="flex" onMouseLeave={() => setPreview(null)}>
      {SEGMENTS.map((i) => {
        const value = i * 25;
        const next = (pct === value ? value - 25 : value) as PantryRemainingPct;
        return (
          <button
            key={i}
            type="button"
            aria-label={`${name} 남은 양 ${next}%로`}
            title={`${next}%`}
            onMouseEnter={() => setPreview(next)}
            onClick={(event) => {
              // Cards open their editor on click; the gauge must not.
              // 카드는 누르면 편집 창이 열린다. 게이지 클릭은 그러면 안 된다.
              event.stopPropagation();
              setPreview(null);
              if (next !== pct) onChange(next);
            }}
            className="flex h-6 items-center px-px focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span
              className={cn(
                "h-2.5 w-5 rounded-sm transition-colors",
                value <= shown ? fill : "bg-muted-token/60",
              )}
            />
          </button>
        );
      })}
    </span>
  );
}

const KIND_TINTS: Record<PantryKind, string> = {
  tea: "bg-tea-green-soft text-tea-green",
  coffee: "bg-coffee-soft text-espresso",
  other: "bg-surface text-taupe",
};

export function kindTint(kind: PantryKind): string {
  return KIND_TINTS[kind];
}

export function KindPill({ kind }: { kind: PantryKind }) {
  return (
    // Same 3rem width as the table's select pill, label centred (운하 2026-12-13).
    // 표의 선택 알약과 같은 3rem 너비, 글자는 가운데 (운하 2026-12-13).
    <span
      className={cn(
        "inline-flex w-12 shrink-0 justify-center rounded-full py-0.5 text-caption-bold",
        KIND_TINTS[kind],
      )}
    >
      {KIND_LABELS[kind]}
    </span>
  );
}

export function LowTag() {
  return (
    <span className="inline-flex shrink-0 rounded-full bg-amber-soft px-1.5 py-px text-micro font-semibold text-amber-ink">
      부족
    </span>
  );
}

// ⋯ menu for one item: optional 수정 (cards), 다 마심, 삭제.
// 항목 하나의 ⋯ 메뉴: (카드만) 수정, 다 마심, 삭제.
export function ItemMenu({
  name,
  onEdit,
  onFinish,
  onDelete,
  className,
}: {
  name: string;
  onEdit?: () => void;
  onFinish: () => void;
  onDelete: () => void;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${name} 메뉴`}
          onClick={(event) => event.stopPropagation()}
          className={cn("h-8 w-8 text-taupe hover:text-ink", className)}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
        {onEdit && (
          <DropdownMenuItem onClick={onEdit}>
            <Pencil className="mr-2 size-4" /> 수정
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onFinish}>
          <CupSoda className="mr-2 size-4" /> 다 마심
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={onDelete}
          className="text-semantic-error focus:bg-semantic-error-soft focus:text-semantic-error"
        >
          <Trash2 className="mr-2 size-4" /> 항목 삭제
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
