import { UserRound } from "lucide-react";
import { PasswordChangeForm } from "@/components/auth/password-change-form";
import { MemorySection } from "@/components/me/memory-section";
import { ProfileForm } from "@/components/me/profile-form";
import { PageHeader } from "@/components/shell/page-header";
import { getMe, getMyMemory } from "@/lib/server-me";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-card-border bg-surface p-5">
      <h2 className="text-body-md font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

// Personal page (plan I-2). A server component: it reads the account from the
// API on every request, then hands it to the client forms that edit it.
// 개인 페이지 (계획 I-2). 서버 컴포넌트: 요청마다 API에서 계정을 읽어, 그것을
// 고치는 클라이언트 폼에 넘긴다.
export default async function MePage() {
  const [me, memory] = await Promise.all([getMe(), getMyMemory()]);
  return (
    <main className="flex flex-1 flex-col items-center overflow-y-auto bg-page px-4 py-8">
      <div className="flex w-full max-w-lg flex-col gap-6">
        <PageHeader icon={UserRound} title="내 정보">
          <p>기본 정보와 다정 AI가 기억하는 메모리</p>
        </PageHeader>
        {me ? (
          <>
            <Section title="기본 정보">
              <ProfileForm me={me} />
            </Section>
            <Section title="메모리">
              <p className="text-body-sm text-taupe">
                다정 AI가 내 대화에서 기억해 두는 요약입니다. 답변할 때 참고합니다.
              </p>
              {memory ? (
                <MemorySection initial={memory} />
              ) : (
                <p role="alert" className="text-body-sm text-semantic-error">
                  메모리를 불러오지 못했습니다.
                </p>
              )}
            </Section>
            <Section title="비밀번호">
              <PasswordChangeForm stayAfterChange />
            </Section>
          </>
        ) : (
          <p role="alert" className="text-body-sm text-semantic-error">
            내 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
        )}
      </div>
    </main>
  );
}
