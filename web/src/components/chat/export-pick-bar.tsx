"use client";

import { useEffect, useRef } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exportFormatLabel, type ExportFormat } from "@/lib/export-sessions";

// The bar that takes the composer's place while messages are being picked for an
// export (운하 2027-01-01): how many are picked, then 전체 선택 · 취소 · 저장. Same
// card shape as the composer, so the bottom of the chat does not jump.
// 내보낼 메시지를 고르는 동안 입력창 자리에 놓이는 막대 (운하 2027-01-01): 고른 수, 그리고
// 전체 선택 · 취소 · 저장. 입력창과 같은 카드 모양이라 대화창 아래가 튀지 않는다.
export function ExportPickBar({
  count,
  total,
  format,
  saving,
  onSelectAll,
  onClear,
  onCancel,
  onSave,
}: {
  count: number;
  // How many messages in this conversation can be picked at all.
  // 이 대화에서 고를 수 있는 메시지 수.
  total: number;
  format: ExportFormat;
  saving: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  // Focus lands here when picking starts, so a keyboard or screen-reader user
  // hears what mode the chat is in.
  // 고르기를 시작하면 포커스가 여기로 와서, 키보드·화면 낭독기 사용자가 지금 어떤
  // 상태인지 알 수 있다.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bar.current?.focus();
  }, []);
  const allPicked = total > 0 && count === total;

  return (
    <div className="px-3 pt-1 pb-3 sm:px-4 sm:pb-4">
      <div
        ref={bar}
        role="region"
        aria-label="내보낼 메시지 고르기"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 rounded-[18px] border border-hairline-strong bg-canvas py-3 pr-3 pl-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:animate-in motion-safe:duration-200 motion-safe:fade-in motion-safe:slide-in-from-bottom-1"
      >
        <div className="flex min-w-0 flex-1 basis-40 flex-col">
          <span aria-live="polite" className="text-body-sm font-semibold text-ink tabular-nums">
            {count}개 선택됨
          </span>
          <span className="text-caption text-mocha">
            {count === 0 ? "담을 메시지를 눌러 고르세요." : `${exportFormatLabel(format)} 파일로 저장합니다.`}
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            className="max-sm:h-10 max-sm:px-3"
            disabled={total === 0 || saving}
            onClick={allPicked ? onClear : onSelectAll}
          >
            {allPicked ? "전체 해제" : "전체 선택"}
          </Button>
          <Button variant="outline" className="max-sm:h-10 max-sm:px-3" disabled={saving} onClick={onCancel}>
            취소
          </Button>
          <Button className="max-sm:h-10 max-sm:px-3" disabled={count === 0 || saving} onClick={onSave}>
            <Download aria-hidden />
            {saving ? "저장 중…" : "저장"}
          </Button>
        </div>
      </div>
    </div>
  );
}
