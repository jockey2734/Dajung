"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROLE_LABELS } from "@/lib/roles";
import type { Me } from "@/lib/server-me";

const NICKNAME_MAX = 30;
const TOO_LONG = `별명은 ${NICKNAME_MAX}자까지 쓸 수 있습니다.`;
const SAVE_FAILED = "별명을 저장하지 못했습니다. 다시 시도해 주세요.";

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-taupe">{label}</dt>
      <dd className="text-body-sm text-ink">{value}</dd>
    </div>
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
      setNotice("별명을 저장했습니다.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-4">
        <Field label="실명" value={me.name} />
        <Field label="이메일" value={me.email} />
        <Field label="역할" value={ROLE_LABELS[me.role]} />
        <Field label="직책" value={me.title ?? "없음"} />
      </dl>
      <p className="text-caption text-taupe">실명 오타는 관리자에게 말해 주세요.</p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-2">
        <Label htmlFor="nickname">별명</Label>
        <div className="flex gap-2">
          <Input
            id="nickname"
            type="text"
            maxLength={NICKNAME_MAX}
            placeholder="비워 두면 실명이 보입니다"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
          />
          <Button type="submit" disabled={isPending}>
            {isPending ? "저장 중..." : "별명 저장"}
          </Button>
        </div>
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
