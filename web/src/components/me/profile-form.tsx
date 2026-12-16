"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { displayName } from "@/lib/display-name";
import { ROLE_LABELS } from "@/lib/roles";
import type { Me } from "@/lib/server-me";

const NICKNAME_MAX = 30;
const TOO_LONG = `별명은 ${NICKNAME_MAX}자까지 쓸 수 있습니다.`;
const SAVE_FAILED = "별명을 저장하지 못했습니다. 다시 시도해 주세요.";

function Pill({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-soft px-2.5 py-0.5 text-caption whitespace-nowrap text-mocha">
      <span className="text-taupe">{label}</span>
      <span className="font-medium text-ink">{value}</span>
    </span>
  );
}

// Account facts are read-only; only the nickname is editable (plan I-2, owner
// decision 2026-12-06). Saving refreshes the server components so the top bar
// shows the new name.
// 계정 정보는 읽기 전용이고 별명만 고칠 수 있다 (계획 I-2, 운하 결정 2026-12-06).
// 저장하면 서버 컴포넌트를 다시 그려 상단 바에 새 이름이 보인다.
export function ProfileForm({ me }: { me: Me }) {
  const router = useRouter();
  const [nickname, setNickname] = useState(me.nickname ?? "");
  // The last saved nickname: 별명 저장 wakes up only when the box differs from it.
  // 마지막으로 저장한 별명. 칸이 이것과 다를 때만 별명 저장이 켜진다.
  const [savedNickname, setSavedNickname] = useState(me.nickname ?? "");
  const changed = nickname !== savedNickname;
  // The avatar follows the saved name; the caption follows the box as you type.
  // 아바타는 저장된 이름을, 안내 글은 입력하는 대로 칸을 따른다.
  const shown = displayName({ name: me.name, nickname: savedNickname });
  const preview = displayName({ name: me.name, nickname });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nickname }),
      });
      if (!res.ok) {
        setError(res.status === 422 ? TOO_LONG : SAVE_FAILED);
        return;
      }
      setSavedNickname(nickname);
      setNotice("별명을 저장했습니다.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Espresso monogram like the hall of fame, then the facts as pills (운하 2026-12-13).
          명예의 전당 같은 에스프레소 모노그램, 그 옆에 계정 정보를 알약으로 (운하 2026-12-13). */}
      <div className="flex items-center gap-4">
        <span
          aria-hidden
          data-avatar
          className="relative grid size-14 shrink-0 place-items-center rounded-full border border-monogram-ring/50 bg-[radial-gradient(circle_at_30%_25%,var(--color-monogram-from),var(--color-monogram-to)_75%)] font-heading text-2xl font-bold text-monogram-ink shadow-[inset_0_0_14px_var(--color-monogram-glow)]"
        >
          <span className="pointer-events-none absolute inset-[5px] rounded-full ring-1 ring-monogram-ring/25 ring-inset" />
          {Array.from(shown)[0] ?? ""}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="truncate text-heading-4 font-semibold text-ink">{me.name}</p>
          <p className="truncate text-caption text-taupe">{me.email}</p>
          <div className="mt-0.5 flex flex-wrap gap-1.5">
            <Pill label="역할" value={ROLE_LABELS[me.role]} />
            {me.title && <Pill label="직책" value={me.title} />}
          </div>
        </div>
      </div>
      {/* 별명 on one row with its button, and one quiet helper line under it
          (운하 improve.md, 2026-12-15).
          별명 칸과 버튼을 한 줄에, 그 아래 조용한 안내 한 줄 (운하 improve.md, 2026-12-15). */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2 sm:gap-3">
          <Label htmlFor="nickname" className="shrink-0 text-body-sm-medium text-mocha">
            별명
          </Label>
          <Input
            id="nickname"
            type="text"
            name="nickname"
            autoComplete="off"
            maxLength={NICKNAME_MAX}
            placeholder="비워 두면 실명이 보입니다"
            aria-describedby="nickname-help"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            type="submit"
            variant={changed ? "default" : "outline"}
            disabled={isPending || !changed}
            className="shrink-0"
          >
            {isPending ? "저장 중…" : "별명 저장"}
          </Button>
        </div>
        <p id="nickname-help" className="text-caption text-taupe">
          <span aria-live="polite">
            화면 표시 이름: <span className="font-medium text-mocha">{preview}</span>
          </span>
          {" · "}실명 오타는 관리자에게 말해 주세요.
        </p>
        {error && (
          <p role="alert" className="text-body-sm text-semantic-error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-body-sm text-semantic-success">
            {notice}
          </p>
        )}
      </form>
    </div>
  );
}
