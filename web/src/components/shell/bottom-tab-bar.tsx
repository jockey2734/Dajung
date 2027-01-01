"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PAGES, tutorialTarget } from "@/components/shell/page-switcher";
import { pageThemeFor } from "@/components/shell/page-theme";
import { showsPage } from "@/lib/roles";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/admin";

// Phones only (below sm): the page buttons sit fixed at the bottom where a thumb
// reaches them, instead of a top row wider than the screen (운하 2026-12-09). The
// layout reserves its height through --tabbar-h, and the home-bar inset keeps the
// buttons above the iPhone gesture bar.
// 휴대폰 전용(sm 미만): 페이지 버튼을 엄지가 닿는 아래에 고정한다. 화면보다 넓던
// 위쪽 줄 대신 (운하 2026-12-09). 레이아웃이 --tabbar-h로 높이를 비워 두고, 홈 바
// 여백으로 아이폰 제스처 바 위에 놓인다.
export function BottomTabBar({ role, minutes = false }: { role: Role | null; minutes?: boolean }) {
  const pathname = usePathname();
  const pages = PAGES.filter(({ href }) => showsPage(role, href, minutes));

  return (
    <nav
      aria-label="페이지"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-canvas pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      {/* One column per page the role sees: 4 for members, 6 for executives, 7 with 회의록.
          역할이 보는 페이지마다 한 칸: 일반 부원 4칸, 집행부 6칸, 회의록까지 7칸. */}
      {/* The tutorial lights the tabs, not the home-bar strip under them (its ring would
          fall off the bottom of an iPhone screen).
          튜토리얼은 탭만 비춘다. 그 밑 홈 바 띠까지 비추면 테두리가 아이폰 화면 아래로
          빠진다. */}
      <div
        data-tutorial="pages"
        className="grid h-16"
        style={{ gridTemplateColumns: `repeat(${pages.length}, minmax(0, 1fr))` }}
      >
        {pages.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              data-tutorial={tutorialTarget(href)}
              data-page={pageThemeFor(href) ?? "chat"}
              className={cn(
                "flex flex-col items-center justify-center gap-1 text-caption transition-colors",
                active ? "font-semibold text-primary" : "text-taupe",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                  active && "bg-primary text-primary-foreground",
                )}
              >
                <Icon className="size-5" />
              </span>
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
