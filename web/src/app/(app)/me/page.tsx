import { ConversationExportSection } from "@/components/me/conversation-export-section";
import { MemorySection } from "@/components/me/memory-section";
import { PasswordCard } from "@/components/me/password-card";
import { ProfileForm } from "@/components/me/profile-form";
import { getMe, getMyMemory } from "@/lib/server-me";

// Personal page (plan I-2). A server component: it reads the account from the
// API on every request, then hands it to the client forms that edit it.
// 개인 페이지 (계획 I-2). 서버 컴포넌트: 요청마다 API에서 계정을 읽어, 그것을
// 고치는 클라이언트 폼에 넘긴다.
export default async function MePage() {
  const [me, memory] = await Promise.all([getMe(), getMyMemory()]);
  return (
    <main className="flex flex-1 flex-col overflow-y-auto bg-page">
      <div className="mx-auto flex w-full max-w-3xl flex-col p-4 sm:p-6">
        {/* No title box: the account menu already says 내 정보, so the h1 is for screen
            readers only, and the three parts live on one paper sheet like the 정보 page
            (운하 improve.md, 2026-12-15).
            제목 상자는 뺀다. 계정 메뉴가 이미 내 정보라고 말하니 h1은 화면 읽기용으로만
            두고, 세 부분을 정보 페이지처럼 종이 시트 한 장에 담는다 (운하 improve.md,
            2026-12-15). */}
        <h1 className="sr-only">내 정보</h1>
        {me ? (
          // One sheet split by 1px hairlines instead of three stacked cards.
          // 세 장의 카드 대신 1px 선으로 나눈 시트 한 장.
          <div
            data-me-sheet
            className="flex flex-col divide-y divide-hairline-soft overflow-hidden rounded-2xl border border-hairline bg-canvas/90 shadow-[inset_0_1px_0_var(--color-sheet-glint),0_1px_2px_rgba(66,42,30,0.05),0_16px_40px_-16px_rgba(66,42,30,0.18)]"
          >
            <section aria-labelledby="me-profile" className="px-4 py-5 sm:px-6">
              <h2 id="me-profile" className="sr-only">
                기본 정보
              </h2>
              <ProfileForm me={me} />
            </section>
            {memory ? (
              <MemorySection initial={memory} />
            ) : (
              <section aria-labelledby="me-memory" className="flex flex-col gap-2 px-4 py-5 sm:px-6">
                <h2 id="me-memory" className="text-heading-4 font-semibold text-ink">
                  메모리
                </h2>
                <p role="alert" className="text-body-sm text-semantic-error">
                  메모리를 불러오지 못했습니다.
                </p>
              </section>
            )}
            <ConversationExportSection />
            <PasswordCard />
          </div>
        ) : (
          <p role="alert" className="text-body-sm text-semantic-error">
            내 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
        )}
      </div>
    </main>
  );
}
