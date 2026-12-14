"use client";

import { Search, X } from "lucide-react";

import { KIND_LABELS, type KindFilter } from "@/lib/pantry-view";
import { cn } from "@/lib/utils";

const KIND_FILTERS: KindFilter[] = ["all", "tea", "coffee", "other"];

// Counts on the left; kind pills and a name search on the right (2026-12-13).
// 왼쪽 개수, 오른쪽 종류 알약과 이름 검색 (2026-12-13).
export function PantryToolbar({
  counts,
  kind,
  onKind,
  query,
  onQuery,
  lowOnly,
  onLowOnly,
}: {
  counts: { total: number; low: number };
  kind: KindFilter;
  onKind: (kind: KindFilter) => void;
  query: string;
  onQuery: (query: string) => void;
  lowOnly: boolean;
  onLowOnly: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex items-center gap-1.5">
        <span className="rounded-full border border-hairline bg-canvas px-2.5 py-1 text-caption text-mocha">
          전체 {counts.total}개
        </span>
        {/* 부족 N개 filters to the low items; clicking again shows all (운하 2026-12-15).
            부족 N개를 누르면 부족한 것만, 다시 누르면 전체 (운하 2026-12-15). */}
        {(counts.low > 0 || lowOnly) && (
          <button
            type="button"
            aria-pressed={lowOnly}
            onClick={() => onLowOnly(!lowOnly)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-caption-bold transition-colors",
              lowOnly
                ? "border-[#9A5B13] bg-[#9A5B13] text-white"
                : "border-transparent bg-[#FBF1DF] text-[#9A5B13] hover:border-[#E8C48A]",
            )}
          >
            부족 {counts.low}개
          </button>
        )}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div role="group" aria-label="종류" className="flex gap-1">
          {KIND_FILTERS.map((value) => {
            const on = value === kind;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                onClick={() => onKind(value)}
                className={cn(
                  "rounded-full border px-3 py-1 text-body-sm transition-colors",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-hairline bg-canvas text-mocha hover:border-hairline-strong hover:text-ink",
                )}
              >
                {value === "all" ? "전체" : KIND_LABELS[value]}
              </button>
            );
          })}
        </div>
        <label className="relative block sm:w-56">
          <span className="sr-only">찻장 검색</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-taupe"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="차·커피 이름 검색..."
            className="h-8 w-full rounded-lg border border-hairline bg-canvas pr-8 pl-8 text-base text-ink placeholder:text-taupe focus-visible:border-primary focus-visible:outline-none sm:text-body-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="검색어 지우기"
              onClick={() => onQuery("")}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-taupe hover:bg-surface hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
      </div>
    </div>
  );
}
