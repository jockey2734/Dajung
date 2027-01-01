"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { PAGES } from "@/components/shell/page-switcher";
import { pageThemeFor } from "@/components/shell/page-theme";
import { showsPage } from "@/lib/roles";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/admin";
import { ENTER_LINK } from "./welcome-hero";

type RoomHref = (typeof PAGES)[number]["href"];

// One plain line per room, confirmed by 운하 (2026-12-23).
// 방마다 한 줄 설명. 운하 확인 (2026-12-23).
export const ROOM_LINES: Record<RoomHref, string> = {
  "/chat": "다정 자료를 읽고 답하는 AI에게 물어보기",
  "/pantry": "동아리에 있는 차와 남은 양 보기",
  "/files": "동아리 문서 모아 보기",
  "/minutes": "회의를 적고 할 일 챙기기",
  "/info": "집행부가 정리한 동아리 정보",
  "/activities": "지금까지 한 활동 기록",
  "/history": "다정이 걸어온 길",
};

/**
 * The rooms this role can open, in the top bar's order.
 *
 * 이 역할이 열 수 있는 방들. 위 막대와 같은 순서.
 */
export function welcomeRooms(role: Role | null, minutes = false) {
  return PAGES.filter(({ href }) => showsPage(role, href, minutes));
}

/**
 * 방 둘러보기 (운하 brief, 2026-12-23): one tile per room this member can open, each in
 * its page's tea colour and linking straight in, then 들어가기 again for those who
 * scrolled.
 *
 * 방 둘러보기 (운하 브리프, 2026-12-23): 이 부원이 열 수 있는 방마다 그 페이지의 차 색
 * 타일 하나, 누르면 바로 들어간다. 스크롤한 사람을 위해 들어가기를 한 번 더 둔다.
 */
export function WelcomeRooms({
  role,
  id,
  minutes = false,
}: {
  role: Role | null;
  id: string;
  minutes?: boolean;
}) {
  const rooms = welcomeRooms(role, minutes);
  // Four tiles sit 2 by 2 even on wide screens, so the grid never leaves a lone tile.
  // 타일이 넷이면 넓은 화면에서도 2×2로 두어 외톨이 타일이 생기지 않게 한다.
  const few = rooms.length <= 4;

  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-8 px-4 pt-4 pb-20 sm:px-6">
      <h2 id={`${id}-title`} className="text-center font-heading text-heading-2 text-ink">
        방 둘러보기
      </h2>
      <ul
        data-room-grid
        className={cn(
          "mx-auto mt-8 grid grid-cols-2 gap-3 sm:gap-4",
          few ? "max-w-2xl" : "max-w-4xl sm:grid-cols-3",
        )}
      >
        {rooms.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              data-page={pageThemeFor(href) ?? "chat"}
              className="group relative flex h-full flex-col gap-3 rounded-2xl border border-hairline bg-auth-card p-4 shadow-[0_8px_30px_rgba(61,46,30,0.06)] transition-[translate,border-color] duration-200 hover:border-[color-mix(in_oklab,var(--primary)_45%,transparent)] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:hover:-translate-y-0.5 sm:p-5"
            >
              <span className="grid size-10 place-items-center rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                <Icon aria-hidden className="size-5" />
              </span>
              <span className="font-heading text-heading-4 text-ink">{label}</span>
              <span className="text-body-sm break-keep text-mocha">{ROOM_LINES[href]}</span>
              <ArrowUpRight
                aria-hidden
                className="absolute top-4 right-4 size-4 text-taupe transition-colors group-hover:text-[var(--primary)] sm:top-5 sm:right-5"
              />
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-10 flex justify-center">
        <Link href="/chat" className={ENTER_LINK}>
          들어가기
        </Link>
      </div>
    </section>
  );
}
