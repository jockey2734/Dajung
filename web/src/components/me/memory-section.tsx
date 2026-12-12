"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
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
import { Label } from "@/components/ui/label";
import { formatRelativeTime } from "@/lib/relative-time";
import type { MyMemory } from "@/lib/server-me";

// Same cap as the API and the weekly job (memory_output_chars).
// API·주간 잡과 같은 상한 (memory_output_chars).
const MEMORY_MAX = 1000;

// Memory on the personal page (plan I-3, owner decision 2026-12-06): view, edit,
// clear, and a switch that only stops answers from using it — the weekly update
// keeps running.
// 개인 페이지의 메모리 (계획 I-3, 운하 결정 2026-12-06): 보기·수정·비우기, 그리고
// 답변에서만 빼는 스위치 — 주간 갱신은 계속된다.
export function MemorySection({ initial }: { initial: MyMemory }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [content, setContent] = useState(initial.content);
  const [saved, setSaved] = useState(initial.content);
  const [updatedAt, setUpdatedAt] = useState(initial.updated_at);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function report(nextError: string | null, nextNotice: string | null) {
    setError(nextError);
    setNotice(nextNotice);
  }

  function toggle(next: boolean) {
    setEnabled(next);
    report(null, null);
    startTransition(async () => {
      const res = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memory_enabled: next }),
      });
      if (!res.ok) {
        setEnabled(!next);
        report("설정을 바꾸지 못했습니다. 다시 시도해 주세요.", null);
        return;
      }
      report(null, next ? "답변에 메모리를 씁니다." : "답변에 메모리를 쓰지 않습니다.");
      // Re-read the layout's /auth/me so the chat footer shows the new state.
      // 레이아웃의 /auth/me를 다시 읽어 채팅 아래 표시가 바로 바뀐다.
      router.refresh();
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    report(null, null);
    startTransition(async () => {
      const res = await fetch("/api/me/memory", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (!res.ok) {
        report(
          res.status === 422
            ? `메모리는 ${MEMORY_MAX}자까지 쓸 수 있습니다.`
            : "메모리를 저장하지 못했습니다. 다시 시도해 주세요.",
          null,
        );
        return;
      }
      const body = (await res.json()) as MyMemory;
      setContent(body.content);
      setSaved(body.content);
      setUpdatedAt(body.updated_at);
      report(null, "메모리를 저장했습니다.");
    });
  }

  function clear() {
    setConfirming(false);
    report(null, null);
    startTransition(async () => {
      const res = await fetch("/api/me/memory", { method: "DELETE" });
      if (!res.ok) {
        report("메모리를 비우지 못했습니다. 다시 시도해 주세요.", null);
        return;
      }
      setContent("");
      setSaved("");
      setUpdatedAt(null);
      report(null, "메모리를 비웠습니다.");
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox
            id="memory-enabled"
            checked={enabled}
            disabled={isPending}
            onCheckedChange={(checked) => toggle(checked === true)}
          />
          <Label htmlFor="memory-enabled">답변에 메모리 사용</Label>
        </div>
        <p className="text-caption text-taupe">
          꺼도 매주 갱신은 계속됩니다. 답변에만 쓰지 않습니다.
        </p>
      </div>

      <form onSubmit={save} className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="memory-content">메모리 내용</Label>
          <span className="text-caption text-taupe">
            {updatedAt ? `마지막 갱신 ${formatRelativeTime(updatedAt)}` : "아직 없음"}
          </span>
        </div>
        <textarea
          id="memory-content"
          rows={8}
          maxLength={MEMORY_MAX}
          placeholder="아직 메모리가 없습니다. 매주 대화를 바탕으로 자동으로 정리됩니다."
          value={content}
          onChange={(event) => setContent(event.target.value)}
          className="w-full resize-y rounded-md border border-hairline bg-surface px-3 py-2 text-body-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <div className="flex items-center justify-between">
          <span className="text-caption text-taupe">
            {content.length} / {MEMORY_MAX}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending || saved === ""}
              onClick={() => setConfirming(true)}
            >
              비우기
            </Button>
            <Button type="submit" disabled={isPending}>
              메모리 저장
            </Button>
          </div>
        </div>
      </form>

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

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>메모리를 비울까요?</DialogTitle>
            <DialogDescription>
              지금 내용과 보관된 이전 내용까지 모두 지워집니다. 다음 주 갱신 때 최근 대화로 다시
              만들어집니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              취소
            </Button>
            <Button onClick={clear}>메모리 비우기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
