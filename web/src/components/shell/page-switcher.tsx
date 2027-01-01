"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Coffee, FileText, Landmark, MessageSquare, NotebookPen, ScrollText } from "lucide-react";
import { pageThemeFor } from "@/components/shell/page-theme";
import { showsPage } from "@/lib/roles";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/admin";

export const PAGES = [
  { href: "/chat", label: "채팅", icon: MessageSquare },
  { href: "/pantry", label: "찻장", icon: Coffee },
  { href: "/files", label: "자료", icon: FileText },
  // 회의록 (ADR-048), 집행부 only and only while the api switch is on.
  // 회의록 (ADR-048). 집행부에게만, api 스위치가 켜져 있을 때만.
  { href: "/minutes", label: "회의록", icon: ScrollText },
  { href: "/info", label: "정보", icon: ClipboardList },
  // 활동 기록, its own tab since 2026-12-15 (운하: not inside 연혁).
  // 활동 기록. 2026-12-15부터 자기 탭 (운하: 연혁 안에 두지 않음).
  { href: "/activities", label: "활동", icon: NotebookPen },
  { href: "/history", label: "연혁", icon: Landmark },
] as const;

// The first-use tutorial spotlights the whole menu, and 정보·활동 for 집행부.
// 첫 사용 튜토리얼이 메뉴 전체와, 집행부에게는 정보·활동을 비춘다.
export function tutorialTarget(href: string): string | undefined {
  return href === "/info" || href === "/activities" ? "staff-pages" : undefined;
}

// Wide screens only; phones get BottomTabBar instead (2026-12-09 mobile layout).
// 넓은 화면 전용. 휴대폰은 대신 BottomTabBar를 쓴다 (2026-12-09 모바일 배치).
export function PageSwitcher({ role, minutes = false }: { role: Role | null; minutes?: boolean }) {
  const pathname = usePathname();
  const pages = PAGES.filter(({ href }) => showsPage(role, href, minutes));

  return (
    <div data-tutorial="pages" className="hidden items-center gap-0.5 rounded-[11px] border border-hairline-strong bg-canvas p-0.5 sm:flex">
      {pages.map(({ href, label, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            data-tutorial={tutorialTarget(href)}
            // Each pill carries its own page's theme, so hovering 찻장 previews
            // green even while chat is open (globals.css [data-page]).
            // 버튼마다 제 페이지 테마를 달아, 채팅 중에도 찻장에 올리면 초록이 미리 보인다.
            data-page={pageThemeFor(href) ?? "chat"}
            className={cn(
              "flex items-center gap-1 rounded-md px-1.5 py-1.5 text-body-sm-medium whitespace-nowrap transition-colors md:px-2 lg:gap-1.5 lg:px-3",
              // The selected page wears its own colour (page-theme.tsx sets the
              // primary family per page; chat stays espresso).
              // 선택된 페이지는 제 색을 입는다 (page-theme.tsx가 페이지마다 primary를
              // 정한다 — 채팅은 에스프레소).
              active
                ? "bg-primary font-semibold text-primary-foreground"
                : "text-mocha hover:bg-primary-soft hover:text-primary",
            )}
          >
            {/* Words only below lg: with 회의록 and the weather chip, icons too ran the row
                into the buttons on the right (measured 2027-01-02).
                lg 아래는 글자만: 회의록과 날씨 칩까지 있으면 아이콘이 오른쪽 버튼을 밀고
                들어갔다 (2027-01-02에 잼). */}
            <Icon className="hidden size-4 lg:block" />
            {label}
          </Link>
        );
      })}
    </div>
  );
}
