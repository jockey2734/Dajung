"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { MARKDOWN_COMPONENTS, MARKDOWN_PLUGINS } from "@/lib/markdown";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import type { MyMemory } from "@/lib/server-me";

// Same cap as the API and the weekly job (memory_output_chars).
// API·주간 잡과 같은 상한 (memory_output_chars).
const MEMORY_MAX = 1000;
// From here the counter turns amber with a note (운하 2026-12-13).
// 여기부터 숫자가 호박색이 되고 안내가 붙는다 (운하 2026-12-13).
const MEMORY_WARN = Math.round(MEMORY_MAX * 0.9);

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
  // Memory is Markdown (prompts/memory_update.md), so it opens rendered; empty opens to edit.
  // 메모리는 마크다운(prompts/memory_update.md)이라 그려진 채로 연다. 비었으면 편집으로.
  const [preview, setPreview] = useState(initial.content.trim() !== "");
  const changed = content !== saved;
  const nearFull = content.length >= MEMORY_WARN;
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
      setPreview(false);
      setUpdatedAt(null);
      report(null, "메모리를 비웠습니다.");
    });
  }

  return (
    <section aria-labelledby="me-memory" className="flex flex-col gap-4 px-4 py-5 sm:px-6">
      {/* Header row: title and status pill on the left, the switch on the right; the pill
          also says when the memory last changed, only when it really has a time
          (운하 improve.md, 2026-12-15).
          머리 줄: 왼쪽에 제목과 상태 알약, 오른쪽에 스위치. 알약은 실제 시각이 있을 때만
          마지막 갱신도 말한다 (운하 improve.md, 2026-12-15). */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 id="me-memory" className="text-heading-4 font-semibold text-ink">
              메모리
            </h2>
            <span
              data-memory-state
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-caption whitespace-nowrap",
                enabled ? "bg-tea-green-soft text-tea-green" : "bg-hairline-soft text-taupe",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  enabled ? "bg-tea-green" : "border border-taupe",
                )}
              />
              {enabled ? "답변에 반영 중" : "일시 중지됨"}
              {updatedAt && (
                // The leading space keeps the read-aloud text apart; CSS drops it visually.
                // 앞 공백은 읽어 줄 때 낱말을 띄운다. 화면에서는 CSS가 지운다.
                <span data-memory-updated className="opacity-80">
                  {` · 마지막 갱신 ${formatRelativeTime(updatedAt)}`}
                </span>
              )}
            </span>
          </div>
          {/* A switch that saves at once (운하 2026-12-13).
              바로 저장되는 스위치 (운하 2026-12-13). */}
          <div className="flex items-center gap-2.5">
            <label htmlFor="memory-enabled" className="text-body-sm-medium text-mocha">
              답변에 메모리 사용
            </label>
            <button
              type="button"
              role="switch"
              id="memory-enabled"
              aria-checked={enabled}
              aria-label="답변에 메모리 사용"
              disabled={isPending}
              onClick={() => toggle(!enabled)}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors outline-none focus-visible:ring-3 focus-visible:ring-primary/25 disabled:opacity-60",
                enabled ? "border-primary bg-primary" : "border-hairline-strong bg-hairline",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "inline-block size-[18px] rounded-full bg-canvas shadow transition-transform motion-reduce:transition-none",
                  enabled ? "translate-x-[21px]" : "translate-x-[2px]",
                )}
              />
            </button>
          </div>
        </div>
        <p className="text-body-sm text-taupe">
          다정 AI가 내 대화에서 기억해 두는 요약입니다. 답변할 때 참고합니다.
        </p>
        <p className="text-caption text-taupe">
          꺼도 매주 갱신은 계속됩니다. 답변에만 쓰지 않습니다.
        </p>
      </div>

      <form
        onSubmit={save}
        className={cn("flex flex-col gap-2 transition-opacity", !enabled && "opacity-60")}
      >
        {/* 편집 | 미리보기 sits at the top right of the memory box.
            편집 | 미리보기는 메모리 칸의 오른쪽 위에. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="memory-content" className="text-body-sm-medium text-mocha">
            메모리 내용
          </Label>
          <div role="group" aria-label="보기 방식" className="flex rounded-md border border-hairline p-0.5">
            {[
              { on: !preview, label: "편집", next: false },
              { on: preview, label: "미리보기", next: true },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={option.on}
                onClick={() => setPreview(option.next)}
                className={cn(
                  "h-6 rounded-[5px] px-2.5 text-[0.8rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                  option.on ? "bg-primary text-primary-foreground" : "text-taupe hover:text-ink",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        {preview ? (
          <div
            role="region"
            aria-label="메모리 미리보기"
            className="min-h-[12.5rem] rounded-md border border-hairline-soft bg-surface-soft/60 px-4 py-3"
          >
            {content.trim() ? (
              <div className="markdown-content text-body-sm text-ink">
                <ReactMarkdown remarkPlugins={MARKDOWN_PLUGINS} components={MARKDOWN_COMPONENTS}>{content}</ReactMarkdown>
              </div>
            ) : (
              <p className="text-body-sm text-taupe">
                아직 메모리가 없습니다. 매주 대화를 바탕으로 자동으로 정리됩니다.
              </p>
            )}
          </div>
        ) : (
          <textarea
            id="memory-content"
            name="memory"
            autoComplete="off"
            rows={8}
            maxLength={MEMORY_MAX}
            placeholder="아직 메모리가 없습니다. 매주 대화를 바탕으로 자동으로 정리됩니다."
            value={content}
            onChange={(event) => setContent(event.target.value)}
            className="w-full resize-y rounded-md border border-hairline-soft bg-canvas/70 px-3 py-2 text-body-sm text-ink transition-colors outline-none placeholder:text-taupe/70 hover:border-primary/30 focus-visible:border-primary focus-visible:bg-canvas focus-visible:ring-3 focus-visible:ring-primary/15"
          />
        )}
        {nearFull && (
          // True to the weekly job: it rewrites old memory + recent chats and cuts at the cap.
          // A warm amber line inside the sheet (운하 improve.md, 2026-12-15).
          // 주간 잡 그대로: 기존 메모리 + 최근 대화로 다시 쓰고 상한에서 자른다.
          // 시트 안의 따뜻한 호박색 한 줄 (운하 improve.md, 2026-12-15).
          <p
            data-memory-warning
            role="note"
            className="flex items-start gap-2 rounded-md border border-amber-line/70 bg-amber-soft px-3 py-2 text-caption text-amber-ink"
          >
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            <span>
              메모리가 한도에 가까워졌습니다. 매주 갱신 때 다정 AI가 다시 줄여 정리하며,{" "}
              {MEMORY_MAX}자를 넘는 끝부분은 잘립니다.
            </span>
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            data-memory-count
            className={cn(
              "text-caption tabular-nums",
              nearFull ? "font-semibold text-amber-ink" : "text-taupe",
            )}
          >
            {content.length} / {MEMORY_MAX}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending || saved === ""}
              onClick={() => setConfirming(true)}
              className="border-semantic-error/30 text-semantic-error hover:bg-semantic-error-soft hover:text-semantic-error"
            >
              비우기
            </Button>
            <Button type="submit" disabled={isPending || !changed}>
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
            <Button
              onClick={clear}
              className="bg-semantic-error text-on-error hover:bg-semantic-error/90"
            >
              메모리 비우기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
