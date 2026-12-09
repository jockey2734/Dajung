"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// The notice itself (SECURITY.md §11, 운하 2026-12-09). Changing it means bumping
// PRIVACY_POLICY_VERSION here and in api/app/routes/privacy.py, so everyone agrees again.
// 고지문 본문 (SECURITY.md §11, 운하 2026-12-09). 바꾸면 여기와 api/app/routes/privacy.py의
// PRIVACY_POLICY_VERSION을 올려 모두가 다시 동의하게 한다.
const POLICY: { title: string; body: string }[] = [
  {
    title: "모으는 것",
    body: "계정 정보(이메일·이름·별명), 질문과 답변, 올린 파일, 답변 평가, 사용 기록.",
  },
  {
    title: "쓰는 곳",
    body: "질문에 답하고, 매주 개인 맞춤 메모리를 만들어 다음 답을 돕는 데만 씁니다. 외부에 팔거나 넘기지 않습니다.",
  },
  {
    title: "처리하는 곳",
    body: "답변은 동아리 서버의 로컬 AI가 만듭니다. 단 집행부 계정은 로컬 답이 연속으로 실패하면 잠시 Anthropic(미국)의 Claude가 대신 답하며, 이때 질문과 관련 자료 일부가 전송됩니다. Anthropic은 이 내용을 AI 학습에 쓰지 않습니다.",
  },
  {
    title: "보는 사람",
    body: "다른 사람의 대화는 운영자 한 명만 볼 수 있습니다 (오류 확인·개선 목적).",
  },
  {
    title: "보관 기간",
    body: "기한 없이 보관합니다. 계정이 정지·탈퇴되어도 기록은 남습니다.",
  },
  {
    title: "삭제 요청",
    body: "대화나 계정 삭제를 원하면 위쪽 책 아이콘(이용 안내)의 문의처로 알려 주세요. 운영자가 지웁니다.",
  },
];

// One row per item: a fixed label column and dark body text with dividers, so the six
// items scan at a glance (운하 2026-12-09: the stacked light-brown text was hard to read).
// 항목마다 한 줄: 고정 폭 제목 칸과 진한 본문, 구분선 — 여섯 항목이 한눈에 들어오게
// (운하 2026-12-09: 세로로 쌓인 옅은 갈색 글씨가 읽기 어려웠다).
function PolicyText() {
  return (
    <dl className="max-h-[50vh] divide-y divide-hairline overflow-y-auto rounded-lg border border-hairline">
      {POLICY.map((item) => (
        <div
          key={item.title}
          className="flex flex-col gap-1 px-4 py-3 sm:grid sm:grid-cols-[6rem_1fr] sm:gap-3"
        >
          <dt className="text-body-sm-medium font-semibold text-primary">{item.title}</dt>
          <dd className="text-body-sm leading-relaxed text-ink">{item.body}</dd>
        </div>
      ))}
    </dl>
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
      <DialogContent
        className="gap-5 p-5 sm:max-w-xl"
        showCloseButton={false}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <DialogHeader className="rounded-lg bg-primary-soft px-4 py-4">
          {/* `!` because cn() cannot tell text-heading-2 is a size and keeps the base text-base. */}
          {/* cn()이 text-heading-2를 글자 크기로 알아보지 못해 기본 text-base가 남으므로 `!`. */}
          <DialogTitle className="text-heading-2! leading-tight! font-bold text-ink">
            개인정보 처리 안내
          </DialogTitle>
          <DialogDescription className="text-body-sm text-ink">
            다정 AI를 쓰기 전에 아래 내용을 읽고 동의해 주세요.
          </DialogDescription>
        </DialogHeader>
        <PolicyText />
        <label className="flex items-center gap-2 text-body-sm-medium font-semibold text-ink">
          <Checkbox
            checked={agreed}
            onCheckedChange={(checked) => setAgreed(checked === true)}
          />
          위 내용에 동의합니다.
        </label>
        {error && (
          <p role="alert" className="text-body-sm text-semantic-error">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={() => void signOut({ redirectTo: "/login" })}>
            취소
          </Button>
          <Button disabled={!agreed || isPending} onClick={handleAgree}>
            동의 후 시작
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
