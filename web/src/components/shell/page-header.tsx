import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Title band for the themed pages (찻장·자료·정보): a pale band in the page
// colour with an icon chip, the serif page title, a short description and an
// optional action. The colours come from page-theme.tsx through primary.
// 테마 페이지(찻장·자료·정보)의 제목 띠: 페이지 색의 옅은 띠에 아이콘 칩, 명조
// 페이지 제목, 짧은 설명, 선택 동작. 색은 page-theme.tsx가 primary로 준다.
//
// On phones the band is one slim row (운하 2026-12-15, every page): no icon chip, a
// smaller title, the action on the same row, the description hidden, and an optional count
// next to the title in its place. keepDetails keeps the description for pages whose
// lines are status, not decoration (the note editor's last-saved line).
// 휴대폰에서는 띠가 얇은 한 줄 (운하 2026-12-15, 모든 페이지): 아이콘 칩은 빼고 제목을 줄이고
// 동작을 같은 줄에, 설명은 숨기고 그 자리에 제목 옆 개수(선택). keepDetails는 설명이
// 장식이 아니라 상태인 페이지(노트 편집기의 마지막 저장 줄)에서 설명을 남긴다.
export function PageHeader({
  icon: Icon,
  title,
  children,
  action,
  count,
  keepDetails = false,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  count?: number;
  keepDetails?: boolean;
}) {
  return (
    <header
      className={cn(
        "flex gap-3 rounded-xl bg-primary-soft px-4 py-2.5 sm:flex-row sm:items-center sm:px-5 sm:py-4",
        keepDetails ? "flex-col" : "flex-row items-center",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:items-start sm:gap-3">
        <span
          aria-hidden
          className="hidden size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground sm:flex"
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          {/* The count sits beside the h1, not in it, so the page title stays "자료 목록".
              개수는 h1 안이 아니라 옆에 두어 페이지 제목이 "자료 목록" 그대로다. */}
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-[20px] leading-7 font-bold text-ink sm:text-heading-1 sm:leading-[1.2]">{title}</h1>
            {count !== undefined && (
              <span
                data-header-count
                className="shrink-0 rounded-full bg-canvas/70 px-2 py-0.5 text-caption font-medium text-mocha tabular-nums sm:hidden"
              >
                {count}
              </span>
            )}
          </div>
          {children && (
            <div
              className={cn(
                "flex-col gap-0.5 text-body-sm text-mocha",
                keepDetails ? "flex" : "hidden sm:flex",
              )}
            >
              {children}
            </div>
          )}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}
