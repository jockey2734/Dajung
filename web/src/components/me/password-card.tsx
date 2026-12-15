"use client";

import { useId, useState } from "react";
import { ChevronDown, Lock } from "lucide-react";
import { PasswordChangeForm } from "@/components/auth/password-change-form";
import { cn } from "@/lib/utils";

// Password changes are rare, so the card starts as one row and slides open
// (운하 2026-12-13). The closed form stays mounted but inert, so the slide is smooth
// and nothing inside can take focus. It is the last row of the 내 정보 sheet, like
// 수정 기록 보기 on the 정보 page, so the sheet gives it its line and corners
// (운하 improve.md, 2026-12-15).
// 비밀번호는 드물게 바꾸니 한 줄로 접혀 있다가 미끄러지듯 열린다 (운하 2026-12-13).
// 접힌 폼도 붙어 있되 inert라 부드럽게 열리고 안의 칸이 초점을 받지 않는다. 정보
// 페이지의 수정 기록 보기처럼 내 정보 시트의 마지막 줄이라 선과 모서리는 시트가 준다
// (운하 improve.md, 2026-12-15).
export function PasswordCard() {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <section aria-label="비밀번호" className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-body-sm-medium text-mocha transition-colors outline-none hover:bg-primary-soft/40 focus-visible:bg-primary-soft/40 focus-visible:ring-3 focus-visible:ring-primary/20 focus-visible:ring-inset sm:px-6"
      >
        <Lock aria-hidden className="size-4 text-taupe" />
        <span className="flex-1">비밀번호 변경</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 text-taupe transition-transform duration-300 motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      <div
        id={panel}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          {/* The three fields and the button keep a balanced width (운하 improve.md, 2026-12-15).
              세 칸과 버튼은 알맞은 폭으로 (운하 improve.md, 2026-12-15). */}
          <div data-password-panel className="border-t border-hairline-soft px-4 pt-4 pb-5 sm:px-6">
            <div className="max-w-md">
              <PasswordChangeForm stayAfterChange />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
