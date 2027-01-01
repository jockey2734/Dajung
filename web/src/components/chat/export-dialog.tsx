"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { DEFAULT_EXPORT_FORMAT, EXPORT_FORMATS, type ExportFormat } from "@/lib/export-sessions";
import type { SessionSummary } from "@/lib/chat-types";

// What to put in the file: the whole conversation, or messages picked in the chat.
// 파일에 담을 것: 대화 전체, 또는 대화창에서 고른 메시지.
export type ExportScope = "all" | "pick";

const SCOPES: { id: ExportScope; label: string; hint: string }[] = [
  { id: "all", label: "대화 전체", hint: "이 대화의 질문과 답을 모두 담습니다." },
  { id: "pick", label: "메시지 골라서", hint: "대화창에서 담을 메시지를 직접 고릅니다." },
];

const ROW =
  "flex min-h-10 items-start gap-2.5 rounded-md border border-transparent px-2.5 py-2 text-body-sm text-ink";
const ROW_ON = "cursor-pointer hover:bg-surface has-checked:border-hairline-strong has-checked:bg-surface";

// The 내보내기 pop-up opened from a conversation's ⋯ menu (운하 2027-01-01): one place
// to choose the range (whole conversation or picked messages) and the file format.
// Formats that are not built yet stay visible but cannot be chosen.
// 대화의 ⋯ 메뉴에서 여는 내보내기 팝업 (운하 2027-01-01): 범위(대화 전체·고른 메시지)와
// 파일 형식을 한곳에서 고른다. 아직 만들지 않은 형식은 보이되 고를 수 없다.
export function ExportDialog({
  session,
  onClose,
  onConfirm,
}: {
  // The conversation to export; null keeps the pop-up closed.
  // 내보낼 대화. null이면 팝업은 닫혀 있다.
  session: SessionSummary | null;
  onClose: () => void;
  onConfirm: (session: SessionSummary, scope: ExportScope, format: ExportFormat) => void;
}) {
  const [scope, setScope] = useState<ExportScope>("all");
  const [format, setFormat] = useState<ExportFormat>(DEFAULT_EXPORT_FORMAT);
  // The last conversation stays on screen while the pop-up fades out, and each new
  // opening starts from the defaults.
  // 팝업이 사라지는 동안에는 마지막 대화를 그대로 보여 주고, 새로 열 때마다 기본값에서 시작한다.
  const [shown, setShown] = useState<SessionSummary | null>(session);
  if (session !== null && session !== shown) {
    setShown(session);
    setScope("all");
    setFormat(DEFAULT_EXPORT_FORMAT);
  }
  // After "메시지 고르기" focus belongs to the pick bar, not back on the ⋯ button.
  // "메시지 고르기" 뒤에는 포커스가 ⋯ 버튼이 아니라 고르기 막대로 간다.
  const toPickBar = useRef(false);

  return (
    <Dialog
      open={session !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (!toPickBar.current) return;
          toPickBar.current = false;
          event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>내보내기</DialogTitle>
          <DialogDescription className="truncate">{shown?.title}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-caption-bold text-mocha">범위</legend>
            {SCOPES.map((option) => (
              <label key={option.id} className={cn(ROW, ROW_ON)}>
                <input
                  type="radio"
                  name="export-scope"
                  value={option.id}
                  checked={scope === option.id}
                  onChange={() => setScope(option.id)}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{option.label}</span>
                  <span className="text-caption text-mocha">{option.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-caption-bold text-mocha">파일 형식</legend>
            {EXPORT_FORMATS.map((option) => (
              <label key={option.id} className={cn(ROW, "items-center", option.ready ? ROW_ON : "cursor-not-allowed")}>
                <input
                  type="radio"
                  name="export-format"
                  value={option.id}
                  checked={format === option.id}
                  disabled={!option.ready}
                  onChange={() => setFormat(option.id)}
                  className="size-4 shrink-0 accent-primary"
                />
                <span className={cn("font-medium", !option.ready && "text-mocha")}>{option.label}</span>
                {!option.ready && (
                  <span className="ml-auto rounded-full border border-hairline px-2 py-0.5 text-micro text-mocha">
                    준비 중
                  </span>
                )}
              </label>
            ))}
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button
            disabled={shown === null}
            onClick={() => {
              if (shown === null) return;
              toPickBar.current = scope === "pick";
              onConfirm(shown, scope, format);
            }}
          >
            {scope === "pick" ? "메시지 고르기" : "내보내기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
