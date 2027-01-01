import Image from "next/image";
import Link from "next/link";
import { BookOpen, Shield } from "lucide-react";
import { Clock } from "@/components/shell/clock";
import { PageSwitcher } from "@/components/shell/page-switcher";
import { QuickNav } from "@/components/shell/quick-nav";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { UserMenu } from "@/components/shell/user-menu";
import { WeatherChip } from "@/components/shell/weather-chip";
import { canAccessAdmin } from "@/lib/admin-access";
import type { Role } from "@/types/admin";

export function TopBar({
  userName,
  role,
  minutes = false,
}: {
  userName: string;
  role: Role | null;
  minutes?: boolean;
}) {
  return (
    // The bar's colour runs under the status bar and to the screen edges on iPhone; its
    // content stays inside the safe area (all insets are 0 elsewhere).
    // 아이폰에서 막대 색은 상태 표시줄 밑과 화면 끝까지 깔고, 내용은 안전 영역 안에 둔다
    // (다른 곳은 여백이 모두 0).
    <header className="flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between border-b border-border bg-canvas pt-[env(safe-area-inset-top)] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] sm:pl-[max(1.25rem,env(safe-area-inset-left))]">
      <div className="flex min-w-0 items-center gap-2 md:gap-4">
        <Link href="/chat" className="flex items-center gap-2 font-heading text-heading-3 font-bold text-ink">
          {/* unoptimized: sharp isn't in the standalone image (S8 Dockerfile) —
              Next's optimizer needs it in prod, and this fixed-size 192px
              source needs no transform at 20px anyway (webapp-spec S17). */}
          {/* unoptimized: standalone 이미지(S8 Dockerfile)에 sharp 없음 — Next
              옵티마이저는 프로덕션에서 sharp를 요구하는데, 이 고정 192px 원본은
              20px에서 어차피 변환이 불필요하다 (webapp-spec S17). */}
          {/* Dark: rounded and dimmed like the chat mascot (chat-empty-state.tsx).
              어둠: 채팅 마스코트처럼 둥글고 살짝 어둡게 (chat-empty-state.tsx). */}
          <Image
            src="/icons/mascot-192.png"
            alt="다정 마스코트"
            width={20}
            height={20}
            unoptimized
            className="dark:rounded-[5px] dark:brightness-[0.86]"
          />
          {/* Phones show the mascot only; the name would crowd the icons.
              휴대폰은 마스코트만 — 이름까지 두면 아이콘과 부딪힌다. */}
          {/* Wordmark from xl up: the page pills and the clock need the room below that (2027-01-02).
              xl부터 글자 로고: 그 아래에서는 페이지 버튼과 시각이 자리를 쓴다 (2027-01-02). */}
          <span className="hidden whitespace-nowrap xl:inline">다정 AI</span>
        </Link>
        <PageSwitcher role={role} minutes={minutes} />
      </div>
      <div className="flex items-center gap-2">
        <QuickNav role={role} minutes={minutes} />
        {/* The weather near the campus, left of the guide (owner decision 2027-01-02). */}
        {/* 캠퍼스 근처의 날씨, 이용 안내 왼쪽 (운하 결정 2027-01-02). */}
        <WeatherChip />
        <Clock />
        {/* Guide for every account, in Dajung brown (owner decision 2026-12-08). */}
        {/* 모든 계정의 이용 안내, 다정 갈색 (운하 결정 2026-12-08). */}
        <Link
          href="/guide"
          data-tutorial="guide"
          aria-label="이용 안내"
          title="이용 안내"
          className="inline-flex size-8 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary-soft"
        >
          <BookOpen className="size-4" />
        </Link>
        <ThemeToggle />
        {/* role comes from the layout's live /auth/me fetch, never the
            session claim (webapp-spec S20) — see server-me.ts. */}
        {/* role은 레이아웃의 /auth/me 실시간 조회값 — 세션 claim이 아니다
            (webapp-spec S20). server-me.ts 참고. */}
        {role !== null && canAccessAdmin(role) && (
          <Link
            href="/admin"
            aria-label="관리자 페이지"
            className="inline-flex size-8 items-center justify-center rounded-lg text-taupe transition-colors hover:bg-muted hover:text-espresso"
          >
            <Shield className="size-4" />
          </Link>
        )}
        <UserMenu name={userName} />
      </div>
    </header>
  );
}
