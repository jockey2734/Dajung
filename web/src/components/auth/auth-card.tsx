import Image from "next/image";
import type { ReactNode } from "react";
import { PavilionRoof, TeaDepthScene } from "@/components/scene/tea-depth-scene";
import { Signboard } from "./signboard";

// Shared look for the sign-in pages' fields and main button (운하 2026-12-13):
// taller warm inputs with an espresso focus ring, and a full-width button.
// 로그인·가입 화면 공용 칸·버튼 모양 (운하 2026-12-13): 더 높은 따뜻한 입력칸과
// 에스프레소 초점 테, 전체 폭 버튼.
// `auth-input` keeps the warm tint when the browser autofills (globals.css).
// `auth-input`은 브라우저 자동 완성 때도 따뜻한 바탕을 지킨다 (globals.css).
export const AUTH_INPUT =
  "auth-input h-11 rounded-lg border-hairline-strong bg-auth-field px-3 focus-visible:border-espresso focus-visible:ring-2 focus-visible:ring-espresso/10";
export const AUTH_BUTTON = "h-11 w-full rounded-xl text-sm font-medium";

// Login and signup sit in one centred ivory card (softened from white, 운하 2026-12-13) over the cream page, with a soft
// golden glow behind it so wide monitors don't feel empty (운하 2026-12-13).
// 로그인·가입은 크림 바탕 위 가운데 아이보리 카드 하나에 담고 (흰색에서 누그러뜨림, 운하 2026-12-13), 뒤에 은은한 금빛을 둬
// 넓은 모니터에서도 비어 보이지 않게 한다 (운하 2026-12-13).
export function AuthCard({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    // The signboard stands above the card, so where a phone reports a top inset (notch,
    // status bar) the card moves down enough to keep it clear. Elsewhere the top stays 40px.
    // 현판이 카드 위로 솟으므로, 휴대폰이 위쪽 여백(노치, 상태 막대)을 알리면 현판이 가려지지
    // 않을 만큼 카드를 내린다. 그 밖에는 위쪽 여백이 그대로 40px이다.
    <div className="relative isolate flex min-h-svh flex-col overflow-hidden bg-room px-4 pt-[max(2.5rem,calc(env(safe-area-inset-top)+1.75rem))] pb-10 sm:px-6">
      <div
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 -z-10 size-[min(1100px,140vw)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(224,178,91,0.22)_0%,rgba(160,150,90,0.08)_40%,transparent_70%)]"
      />
      {/* The quiet tea depth scene sits over the glow and under the card; the card
          itself never moves (운하 brief, 2026-12-23). Below md the card fills the screen
          and the hanja would slip behind it, so phones keep only the glow.
          조용한 찻자리 깊이 장면은 금빛 위, 카드 아래에 깔린다. 카드는 움직이지 않는다
          (운하 브리프, 2026-12-23). md보다 좁으면 카드가 화면을 채워 한자가 뒤로 숨으므로
          휴대폰은 금빛만 둔다. */}
      <TeaDepthScene className="hidden md:block" />
      <div className="flex flex-1 flex-col items-center justify-center">
        {/* The card sits in a small pavilion (운하 brief, 2026-12-25): the 茶亭 signboard on
            its top edge and, from md up, the tiled roof behind it, one building with the
            茶正 | 多情 couplets on the pillars. Signboard and roof belong to the card, so they
            stay together on every screen height.
            카드를 작은 정자 안에 둔다 (운하 브리프, 2026-12-25): 카드 윗변에 茶亭 현판을 걸고,
            md부터는 그 뒤에 기와지붕을 올린다. 두 기둥의 주련 茶正 | 多情과 한 채가 된다. 현판과
            지붕은 카드에 붙어 있어 화면 높이가 달라도 늘 함께 있다. */}
        <div className="relative w-full max-w-[420px]">
          <PavilionRoof className="hidden md:block" />
          <main className="rounded-2xl border border-hairline bg-auth-card p-8 shadow-[0_8px_30px_rgba(61,46,30,0.06)] sm:p-10">
            <div className="mb-8 flex flex-col items-center gap-3 text-center">
              {/* The mascot PNG has a cream background, so it sits in a round cream
                  medallion with a thin gold rim (운하 2026-12-13). unoptimized — see
                  top-bar.tsx: no sharp in the standalone image.
                  마스코트 PNG 배경이 크림이라 금테 두른 둥근 크림 메달 안에 둔다
                  (운하 2026-12-13). unoptimized — top-bar.tsx 참고: standalone 이미지에 sharp 없음. */}
              <span
                data-mascot-medallion
                className="grid size-[104px] place-items-center overflow-hidden rounded-full border-[1.5px] border-[#E0B25B]/70 bg-cream shadow-[0_2px_10px_rgba(61,46,30,0.08)]"
              >
                <Image
                  src="/icons/mascot-512.png"
                  alt="다정 마스코트"
                  width={104}
                  height={104}
                  unoptimized
                  className="dark:brightness-[0.86]"
                />
              </span>
              <h1 className="text-display text-ink">다정 AI</h1>
              <p className="text-body-sm text-taupe">성균관대학교 커피·차 동아리 다정 전용 AI</p>
            </div>
            {children}
          </main>
          <Signboard />
        </div>
      </div>
      {footer}
    </div>
  );
}
