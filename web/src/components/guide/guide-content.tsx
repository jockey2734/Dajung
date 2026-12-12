import { BookOpen } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { canAccessAdmin } from "@/lib/admin-access";
import { isExecutive } from "@/lib/roles";
import { type SupportContact, telHref } from "@/lib/support";
import type { Role } from "@/types/admin";

// How to use Dajung AI, by role (ADR-034). Limits are never written as numbers
// here — they live in api config and would go stale; the composer shows them.
// 역할별 다정 AI 사용법 (ADR-034). 한도 숫자는 여기 쓰지 않는다 — api 설정에
// 있어 바뀌면 낡는다. 남은 횟수는 입력창 아래에 보인다.

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-card-border bg-surface p-5">
      <h2 className="text-body-md font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Points({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-body-sm text-ink">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

function SupportCard({ contact }: { contact: SupportContact | null }) {
  if (!contact) {
    return (
      <p className="text-body-sm text-taupe">
        문의처가 아직 설정되지 않았습니다. 집행부에 문의해 주세요.
      </p>
    );
  }
  const tel = contact.phone ? telHref(contact.phone) : null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm text-taupe">
        오류가 나거나 쓰다가 막히면 편하게 연락 주세요.
      </p>
      {contact.name && <p className="text-body-sm font-medium text-ink">{contact.name}</p>}
      <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1.5 text-body-sm">
        {contact.email && (
          <>
            <dt className="text-taupe">이메일</dt>
            <dd>
              <a href={`mailto:${contact.email}`} className="text-ink underline underline-offset-2">
                {contact.email}
              </a>
            </dd>
          </>
        )}
        {contact.phone && (
          <>
            <dt className="text-taupe">전화</dt>
            <dd>
              {tel ? (
                <a href={tel} className="text-ink underline underline-offset-2">
                  {contact.phone}
                </a>
              ) : (
                contact.phone
              )}
            </dd>
          </>
        )}
      </dl>
      {contact.issuesUrl && (
        <div className="flex flex-col gap-1">
          <a
            href={contact.issuesUrl}
            target="_blank"
            rel="noreferrer"
            className="text-body-sm text-ink underline underline-offset-2"
          >
            GitHub Issues에 버그·제안 남기기
          </a>
          <p className="text-caption text-taupe">
            누구나 볼 수 있는 공개 페이지입니다 — 개인정보나 동아리 자료는 올리지 마세요.
          </p>
        </div>
      )}
    </div>
  );
}

export function GuideContent({
  role,
  contact,
}: {
  // null = /auth/me failed: show the 집행부 guide, never the admin part.
  // null = /auth/me 실패: 집행부 안내를 보이고 관리 부분은 보이지 않는다.
  role: Role | null;
  contact: SupportContact | null;
}) {
  const member = role === "member";
  const executive = role === null || isExecutive(role);
  const admin = role !== null && canAccessAdmin(role);

  const askPoints: React.ReactNode[] = [
    "질문은 한 번에 하나씩, 구체적으로 쓸수록 답이 정확해집니다.",
  ];
  if (member) {
    askPoints.push(
      "일반 부원 계정은 동아리의 차·커피·도구 정리 자료와 동아리 기본 정보(창립·중앙동아리 승격)에서 찾아 답합니다. 동아리 규칙·인수인계·지난 연혁은 집행부에 물어보세요.",
      "답 속 [1] 같은 번호는 근거 자료입니다. 마우스를 올리거나 누르면 어느 자료의 어느 부분인지 보입니다.",
      "사진 버튼으로 차 봉지·병 라벨 같은 사진(JPG·PNG, 한 번에 3장)을 올리면, 사진 속 글자(한자 포함)를 읽어 함께 답합니다. 사진을 읽는 데 몇 초 걸립니다.",
    );
  } else {
    askPoints.push(
      "답 속 [1] 같은 번호는 근거 자료입니다. 마우스를 올리거나 누르면 어느 자료의 어느 부분인지 보입니다.",
      "자료에서 답을 찾지 못하면 '웹 검색'이나 '일반 답변'을 고를 수 있습니다. 이때 답은 동아리 자료 근거가 없습니다.",
      "파일을 끌어다 놓거나 클립 버튼으로 첨부하면, 그 대화의 질문에 함께 참고합니다.",
      "로컬 모델이 연달아 실패하면 잠시 유료 모델(Claude)이 대신 답하고, 답에 표시가 붙습니다.",
    );
  }
  askPoints.push(
    "오늘 남은 질문 수는 입력창 아래에 보입니다. 한국 시간 자정에 다시 채워지고, 실패한 답은 세지 않습니다.",
    "왼쪽 목록(휴대폰은 ≡ 버튼)에서 지난 대화를 다시 열거나, 이름을 바꾸거나, 지울 수 있습니다.",
  );

  const accountPoints: React.ReactNode[] = [
    "오른쪽 위 이름을 누르면 '내 정보'에서 별명과 비밀번호를 바꿀 수 있습니다.",
    "메모리는 다정 AI가 내 대화에서 기억해 두는 요약입니다. 내 정보에서 고치거나 끌 수 있습니다.",
  ];
  if (role === "staff" || role === null) {
    accountPoints.push(
      "집행부 계정은 임기가 끝나면 일반 부원 계정으로 바뀝니다. 학기별 명단에 오르면 임기가 학기 말까지 늘어나고, 예전 대화는 그대로 남습니다.",
    );
  }

  const adminPoints: React.ReactNode[] = [
    "권한 이양: 다음 회장을 지정합니다. 넘긴 회장은 7개월 임기의 집행부 계정이 됩니다.",
    "계정: 정보 수정, 임기 수정(집행부만, 표의 날짜를 눌러도 됩니다), 중지, 비밀번호 재설정, 집행부로 지정·일반 부원으로 변경. owner와 회장은 임기가 없습니다.",
    "찻장 편집: 일반 부원 행의 '찻장 편집 허락'을 누르면 그 부원이 찻장을 추가·수정할 수 있습니다. 역할이 바뀌면 다시 꺼집니다.",
    "질문 한도: 계정별 오늘 질문 수를 보고, 한 명 또는 모두의 오늘 횟수를 초기화하고, 계정을 무제한이나 개인 한도로 정합니다. 행사 때는 전체 한도를 잠시 끌 수 있습니다.",
    "통과번호: 집행부용(1–14일)·일반 부원용(1–30일). 만료 전까지 여러 명이 같은 번호로 가입하니 카톡·문자로 받을 사람에게만 보내세요.",
    "학기별 명단: 명단에 오른 집행부는 임기가 학기 말까지 늘어납니다.",
    "문서: 동아리 자료를 올리거나 지웁니다. 올린 자료는 잠시 뒤 검색에 반영됩니다.",
  ];
  if (role === "owner") {
    adminPoints.push(
      "대화: 모든 사람의 대화를 읽기 전용으로 봅니다. 사람별로 거르고, 본인이 지운 대화도 볼 수 있습니다. 오류 확인·자료 개선에만 쓰세요.",
      "시스템: 백업과 복구 점검 상태를 봅니다.",
    );
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-6">
      <PageHeader icon={BookOpen} title="이용 안내">
        <p>역할에 맞춰 다정 AI를 쓰는 법</p>
      </PageHeader>

      <Section title="다정 AI란">
        <p className="text-body-sm text-ink">
          {member
            ? "차·커피·도구에 관한 질문에 동아리 정리 자료를 찾아 답하는 다정 동아리의 도우미입니다."
            : "차 지식·장비 사용법·운영 규칙·인수인계 같은 동아리 자료를 찾아, 근거와 함께 답하는 다정 동아리의 도우미입니다."}
        </p>
      </Section>

      <Section title="질문하기">
        <Points items={askPoints} />
      </Section>

      {executive && (
        <Section title="찻장·자료·정보">
          <Points
            items={[
              "찻장: 동아리 차 재고(봉지·통 수, 남은 양)를 보고 기록합니다.",
              "자료: 다정 AI가 근거로 쓰는 동아리 자료 목록입니다. 볼 수 있는 자료만 답의 근거가 됩니다.",
              "자료 올리기: 폴더와 파일을 고르고 '파일을 업로드하시겠습니까?'에서 수락하면 올라갑니다. 집행부는 올린 자료를 지울 수 없으니, 지워야 하면 운영자나 회장에게 말해 주세요.",
              "정보: 회비·쓰는 플랫폼·집행부 결정 같은 지금 기준의 동아리 정보를 고칩니다. 저장하면 잠시 뒤 답에 반영되고, 고친 기록이 남습니다.",
            ]}
          />
        </Section>
      )}

      {member && (
        <Section title="찻장">
          <Points
            items={[
              "찻장: 동아리방에 남은 차·커피(봉지·통 수, 남은 양)를 볼 수 있습니다.",
              "운영자나 회장이 '찻장 편집'을 허락하면 직접 추가·수정할 수 있습니다.",
            ]}
          />
        </Section>
      )}

      <Section title="연혁">
        <Points
          items={[
            "연혁: 2015년 창립부터 지금까지 다정이 걸어온 길을 봅니다. 위 그래프의 막대(회장 임기)나 점(주요 사건)을 누르면 그해 카드로 이동합니다.",
            "명예의 전당: 연혁 첫 화면의 버튼으로 들어갑니다. 다정을 지금의 다정으로 만든 사람들의 카드를 누르면 이야기와 동료 한마디가 열립니다. 본인 동의를 받은 사람만 올라갑니다.",
            ...(executive
              ? ["연혁은 화면에서 고칠 수 없습니다. 빠지거나 틀린 내용은 운영자에게 알려 주세요."]
              : []),
          ]}
        />
      </Section>

      <Section title="내 정보">
        <Points items={accountPoints} />
      </Section>

      {admin && (
        <Section title="관리">
          <p className="text-body-sm text-taupe">오른쪽 위 방패 버튼의 관리자 페이지에서 합니다.</p>
          <Points items={adminPoints} />
        </Section>
      )}

      <Section title="문의">
        <SupportCard contact={contact} />
      </Section>
    </div>
  );
}
