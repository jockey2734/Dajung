"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  Archive,
  ChevronDown,
  ClipboardList,
  Eye,
  Server,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

// The notice itself (SECURITY.md §11, 운하 2026-12-09; summary added 2026-12-15; the
// download record line added 2026-12-25, ADR-042; the web search sentence added
// 2027-01-02, 운하; the minutes sentences added for version 2027-01-03, ADR-048). Changing either list means bumping
// PRIVACY_POLICY_VERSION in lib/privacy-consent.ts and in api/app/routes/privacy.py,
// so everyone agrees again.
// 고지문 본문 (SECURITY.md §11, 운하 2026-12-09; 요약은 2026-12-15 추가; 내려받기 기록
// 한 줄은 2026-12-25 추가, ADR-042; 웹 검색 문장은 2027-01-02 추가, 운하; 회의록 문장은 2027-01-03 판에 추가, ADR-048). 두 목록 중
// 하나라도 바꾸면 lib/privacy-consent.ts와
// api/app/routes/privacy.py의 PRIVACY_POLICY_VERSION을 올려 모두가 다시 동의하게 한다.

// Always visible: what is collected and why, where it is processed (the US transfer),
// how long it is kept, and who reads it and how to delete. These are the points a
// consent must show plainly, so none of them hides behind the details toggle.
// 항상 보이는 요약: 모으는 것과 목적, 처리하는 곳(미국 전송), 보관 기간, 보는 사람과
// 삭제 방법. 동의 화면에 분명히 보여야 하는 내용이라 자세히 보기 뒤에 숨기지 않는다.
const SUMMARY: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: ClipboardList,
    title: "수집 및 이용",
    body: "계정 정보(이메일·이름·별명), 질문과 답변, 올린 파일, 답변 평가, 사용 기록을 모읍니다. 집행부가 회의록 페이지에 적은 회의 메모와 회의록, 출석한 사람의 이름도 모읍니다. 질문에 답하고 매주 개인 맞춤 메모리를 만드는 데만 쓰며, 외부에 팔거나 넘기지 않습니다.",
  },
  {
    icon: Server,
    title: "처리하는 곳",
    body: "답변은 동아리 서버의 로컬 AI가 만듭니다. 집행부 계정은 로컬 답이 연속으로 실패하면 잠시 Anthropic(미국)의 Claude가 대신 답하며, 이때 질문과 관련 자료 일부가 전송됩니다. Anthropic은 이 내용을 AI 학습에 쓰지 않습니다. 웹 검색을 쓰면 검색어가 네이버 검색으로 전송됩니다.",
  },
  {
    icon: Archive,
    title: "보관 기간",
    body: "기한 없이 보관합니다. 계정이 정지·탈퇴되어도 기록은 남습니다. 회의 메모와 회의록은 화면에서 지워도 동아리 서버에 남습니다.",
  },
  {
    icon: Eye,
    title: "열람 및 삭제",
    body: "다른 사람의 대화는 운영자 한 명만 오류 확인·개선 목적으로 볼 수 있습니다. 집행부가 자료 원본이나 공유 파일을 내려받으면 누가·무엇을·언제 받았는지 남고, 이 기록은 운영자와 회장이 봅니다. 회의록은 집행부가 봅니다. 회의 메모는 그 학기 명단에 계정이 연결된 집행부만 봅니다. 운영자는 서버에서 볼 수 있습니다. 대화나 계정 삭제는 이용 안내(위쪽 책 아이콘)의 문의처로 요청하면 운영자가 지웁니다.",
  },
];

// The full six items as agreed on 2026-12-09 (plus the download record line, 2026-12-25),
// behind the details toggle.
// 2026-12-09에 동의받은 여섯 항목 (2026-12-25에 내려받기 기록 한 줄 추가), 자세히 보기 안에 둔다.
const POLICY: { title: string; body: string }[] = [
  {
    title: "모으는 것",
    body: "계정 정보(이메일·이름·별명), 질문과 답변, 올린 파일, 답변 평가, 사용 기록. 집행부가 회의록 페이지에 적은 회의 메모와 회의록, 출석한 사람의 이름.",
  },
  {
    title: "쓰는 곳",
    body: "질문에 답하고, 매주 개인 맞춤 메모리를 만들어 다음 답을 돕는 데만 씁니다. 외부에 팔거나 넘기지 않습니다.",
  },
  {
    title: "처리하는 곳",
    body: "답변은 동아리 서버의 로컬 AI가 만듭니다. 단 집행부 계정은 로컬 답이 연속으로 실패하면 잠시 Anthropic(미국)의 Claude가 대신 답하며, 이때 질문과 관련 자료 일부가 전송됩니다. Anthropic은 이 내용을 AI 학습에 쓰지 않습니다. 웹 검색을 쓰면 검색어가 네이버 검색으로 전송됩니다.",
  },
  {
    title: "보는 사람",
    body: "다른 사람의 대화는 운영자 한 명만 볼 수 있습니다 (오류 확인·개선 목적). 집행부가 자료 원본이나 공유 파일을 내려받으면 누가·무엇을·언제 받았는지 남고, 이 기록은 운영자와 회장이 봅니다. 회의록은 집행부가 봅니다. 회의 메모는 그 학기 명단에 계정이 연결된 집행부만 봅니다. 운영자는 서버에서 볼 수 있습니다.",
  },
  {
    title: "보관 기간",
    body: "기한 없이 보관합니다. 계정이 정지·탈퇴되어도 기록은 남습니다. 회의 메모와 회의록은 화면에서 지워도 동아리 서버에 남습니다.",
  },
  {
    title: "삭제 요청",
    body: "대화나 계정 삭제를 원하면 위쪽 책 아이콘(이용 안내)의 문의처로 알려 주세요. 운영자가 지웁니다.",
  },
];

function Summary() {
  return (
    <ul className="flex flex-col gap-5">
      {SUMMARY.map(({ icon: Icon, title, body }) => (
        <li key={title} className="flex gap-3">
          <Icon aria-hidden className="mt-0.5 size-[18px] shrink-0 text-mocha" />
          <div className="flex flex-col gap-1">
            <p className="text-body-sm-medium font-semibold text-ink">{title}</p>
            <p className="text-body-sm leading-relaxed text-mocha">{body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

// Borderless soft-tinted toggle bar; the panel opens with a grid-rows transition and is
// inert while shut.
// 테두리 없이 옅게 칠한 토글 막대. 패널은 grid-rows 전환으로 열리고, 닫혀 있을 때는 inert다.
function Details() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="privacy-details"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between rounded-[12px] bg-surface-soft px-4 text-body-sm-medium font-semibold text-espresso transition-colors outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-espresso/20"
      >
        세부 처리 기준 자세히 보기
        <ChevronDown
          aria-hidden
          className={`size-4 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div
        id="privacy-details"
        inert={!open}
        className={`grid transition-[grid-template-rows] duration-200 ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="overflow-hidden">
          <dl className="mt-2 flex flex-col gap-3 rounded-[12px] bg-surface-soft px-4 py-4">
            {POLICY.map((item) => (
              <div key={item.title} className="flex flex-col gap-0.5">
                <dt className="text-body-sm-medium font-semibold text-ink">{item.title}</dt>
                <dd className="text-body-sm leading-relaxed text-mocha">{item.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

export function PrivacyConsentModal({ version }: { version: string }) {
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleAgree() {
    startTransition(async () => {
      const res = await fetch("/api/privacy-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (!res.ok) {
        setError("동의 처리에 실패했습니다. 다시 시도해 주세요.");
        return;
      }
      // Server layout re-runs getPrivacyConsentStatus() and stops rendering
      // this modal once it sees the new consent row.
      // 서버 레이아웃이 getPrivacyConsentStatus()를 재실행해 동의 반영을
      // 확인하면 이 모달을 더 이상 렌더링하지 않는다.
      router.refresh();
    });
  }

  return (
    <Dialog open>
      {/* Consent is a gate: Esc and outside clicks do nothing; 취소 is the only way out.
          Mobile: bottom sheet (no drag handle, it cannot be swiped away) that scrolls as one
          page, so reaching the buttons means passing every point. sm+: centred card whose
          body scrolls above pinned buttons.
          동의는 관문이다: Esc·바깥 클릭은 아무 일도 안 하고, 취소만이 나가는 길이다.
          모바일은 하단 시트(밀어서 닫을 수 없으니 손잡이 없음)가 한 장으로 스크롤돼 버튼에
          닿으려면 모든 항목을 지나게 된다. sm 이상은 본문만 스크롤되고 버튼이 고정된 카드. */}
      <DialogContent
        data-consent-sheet
        className="top-auto bottom-0 left-0 flex max-h-[88dvh] overflow-y-auto overscroll-contain sm:overflow-visible w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none rounded-t-3xl border border-b-0 border-hairline bg-canvas p-0 text-ink shadow-[0_20px_48px_rgb(66_42_30/0.12)] ring-0 max-sm:data-open:zoom-in-100 max-sm:data-open:slide-in-from-bottom max-sm:duration-300 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[90dvh] sm:max-w-[460px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px] sm:border-b sm:duration-200"
        showCloseButton={false}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <div className="flex flex-col gap-5 px-6 pt-6 pb-3 sm:min-h-0 sm:flex-1 sm:overflow-y-auto sm:px-8 sm:pt-7">
          <div className="flex flex-col gap-2">
            <span className="flex size-10 items-center justify-center rounded-full bg-surface">
              <ShieldCheck aria-hidden className="size-5 text-mocha" />
            </span>
            <div className="flex flex-col gap-1.5">
              <DialogTitle className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink">
                개인정보 처리 안내
              </DialogTitle>
              <DialogDescription className="text-body-sm leading-normal text-mocha">
                다정 AI를 시작하기 전에 아래 내용을 확인해 주세요.
              </DialogDescription>
            </div>
          </div>
          <Summary />
          <Details />
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t border-hairline px-6 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-7">
          {/* A hairline above splits reading from acting. The whole row is the label, so
              tapping anywhere on it ticks the box; the note below lines up with its text. */}
          {/* 위쪽 hairline이 읽는 곳과 누르는 곳을 나눈다. 줄 전체가 label이라 어디를 눌러도
              체크되고, 아래 안내 줄은 label 글자 시작에 맞춘다. */}
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg text-body-sm-medium font-semibold text-ink">
            <Checkbox
              checked={agreed}
              onCheckedChange={(checked) => setAgreed(checked === true)}
              className="size-5 rounded-md border-hairline-strong data-checked:border-espresso data-checked:bg-espresso"
            />
            위 개인정보 처리 안내를 확인했으며 동의합니다.
          </label>
          <p className="-mt-2 pl-8 text-micro leading-relaxed text-taupe">
            동의하지 않으면 다정 AI를 쓸 수 없으며, 취소하면 로그아웃됩니다.
          </p>
          {error && (
            <p role="alert" className="text-body-sm text-semantic-error">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-1 sm:flex-row-reverse sm:items-center sm:justify-between sm:gap-2">
            <button
              type="button"
              disabled={!agreed || isPending}
              onClick={handleAgree}
              className="h-[50px] w-full rounded-xl bg-espresso px-5 text-body-sm-medium font-semibold text-on-primary transition-[background-color,opacity] duration-200 outline-none hover:bg-ink focus-visible:ring-2 focus-visible:ring-espresso/30 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-40 sm:h-11 sm:w-auto sm:rounded-full"
            >
              동의하고 시작하기
            </button>
            <button
              type="button"
              onClick={() => void signOut({ redirectTo: "/login" })}
              className="h-11 w-full rounded-lg px-3 text-body-sm text-taupe transition-colors outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-espresso/20 sm:w-auto"
            >
              취소하고 로그아웃
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
