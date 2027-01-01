import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageThemeScope } from "@/components/shell/page-theme";
import { BottomTabBar } from "@/components/shell/bottom-tab-bar";
import { TopBar } from "@/components/shell/top-bar";
import { PrivacyConsentModal } from "@/components/shell/privacy-consent-modal";
import { ToastProvider } from "@/components/shell/toast-provider";
import { resolveAppGate } from "@/lib/admin-access";
import { displayName } from "@/lib/display-name";
import { getPrivacyConsentStatus, PRIVACY_POLICY_VERSION } from "@/lib/privacy-consent";
import { RoleProvider } from "@/lib/role-context";
import { getMe } from "@/lib/server-me";
import { getMinutesEnabled } from "@/lib/server-minutes";
import { cn } from "@/lib/utils";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // middleware.ts already redirects unauthenticated requests to /login, so
  // `session` is guaranteed here — this call just reads the name for the shell.
  // middleware.ts가 미인증 요청을 이미 /login으로 보내므로 여기선 session이
  // 보장된다 — 이 호출은 셸에 쓸 이름만 읽는다.
  const [session, consent, me] = await Promise.all([
    auth(),
    getPrivacyConsentStatus(),
    getMe(),
  ]);

  // Forced password change (webapp-spec S20): after an admin reset, no (app)
  // screen renders until the password is changed — /password lives outside
  // this layout, so the redirect can't loop.
  // 강제 비번 변경 (webapp-spec S20): 관리자 재설정 후에는 비밀번호를 바꾸기
  // 전까지 어떤 (app) 화면도 렌더되지 않는다 — /password는 이 레이아웃 밖이라
  // 리다이렉트가 루프하지 않는다.
  const gate = resolveAppGate(me);
  if (gate) redirect(gate);
  const role = me?.role ?? null;
  const minutes = await getMinutesEnabled(role);

  return (
    // The page colour theme wraps the top bar too, so the selected page pill
    // takes the page colour.
    // 페이지 색 테마는 상단 바까지 감싸 선택된 페이지 버튼도 그 색을 따른다.
    // --tabbar-h is the phone bottom tab bar's height (0 on wide screens or when there
    // is no tab bar); main pads by it and the chat page subtracts it. dvh is the height
    // a phone actually shows, without the area under the browser's toolbars.
    // --topbar-h is the top bar's height: 3.5rem plus the status-bar area when the
    // home-screen app draws under it (0 elsewhere).
    // --tabbar-h는 휴대폰 아래 탭 바 높이(넓은 화면·탭 바 없음이면 0). main이 그만큼
    // 띄우고 채팅 페이지가 그만큼 뺀다. dvh는 브라우저 도구 막대 밑을 뺀 실제 높이.
    // --topbar-h는 위 막대 높이: 3.5rem에 홈 화면 앱이 상태 표시줄 밑까지 그릴 때의
    // 그 높이를 더한다(그 밖에는 0).
    <PageThemeScope
      className={cn(
        "flex min-h-dvh flex-col",
        // Every role has a tab bar now — members get 채팅 and 찻장 (ADR-034).
        // 이제 모든 역할에 탭 바가 있다 — 일반 부원은 채팅·찻장 (ADR-034).
        "[--tabbar-h:calc(4rem+env(safe-area-inset-bottom))] sm:[--tabbar-h:0px]",
        "[--topbar-h:calc(3.5rem+env(safe-area-inset-top))]",
      )}
    >
      {/* Live from the DB so a new nickname shows on the next refresh (plan I-2).
          DB에서 바로 읽어 바꾼 별명이 다음 새로고침에 바로 보인다 (계획 I-2). */}
      <TopBar
        userName={me ? displayName(me) : (session?.user.name ?? "")}
        role={role}
        minutes={minutes}
      />
      {/* A flex column, so a page can grow to fill the screen with flex-1 (h-full
          resolved to nothing here, and the page background stopped at its content).
          세로 flex라 페이지가 flex-1로 화면을 채운다 (h-full은 여기서 높이가 없어
          페이지 배경이 내용 끝에서 멈췄다). */}
      {/* Sideways iPhone: keep pages clear of the Dynamic Island and the rounded
          corners (the insets are 0 everywhere else).
          가로 아이폰: 페이지를 다이내믹 아일랜드와 둥근 모서리에서 띄운다(다른 곳은 0). */}
      <main className="flex flex-1 flex-col pr-[env(safe-area-inset-right)] pb-(--tabbar-h) pl-[env(safe-area-inset-left)]">
        <RoleProvider role={role} memoryEnabled={me?.memory_enabled ?? null} consented={consent.consented}>
          {children}
        </RoleProvider>
      </main>
      <BottomTabBar role={role} minutes={minutes} />
      {!consent.consented && <PrivacyConsentModal version={PRIVACY_POLICY_VERSION} />}
      <ToastProvider />
    </PageThemeScope>
  );
}
