"use client";

import { useId, useState } from "react";
import { ChevronDown, Lock } from "lucide-react";
import { PasswordChangeForm } from "@/components/auth/password-change-form";
import { cn } from "@/lib/utils";

// Password changes are rare, so the card starts as one row and slides open
// (운하 2026-12-13). The closed form stays mounted but inert, so the slide is smooth
// and nothing inside can take focus.
// 비밀번호는 드물게 바꾸니 한 줄로 접혀 있다가 미끄러지듯 열린다 (운하 2026-12-13).
// 접힌 폼도 붙어 있되 inert라 부드럽게 열리고 안의 칸이 초점을 받지 않는다.
export function PasswordCard() {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <section aria-label="비밀번호" className="flex flex-col rounded-lg border border-card-border bg-surface">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-lg px-5 py-4 text-left transition-colors hover:bg-primary-soft/40"
      >
        <Lock aria-hidden className="size-4 text-taupe" />
        <span className="flex-1 text-body-md font-semibold text-ink">비밀번호 변경</span>
        <ChevronDown
          aria-hidden
          className={cn("size-4 text-taupe transition-transform duration-300", open && "rotate-180")}
        />
      </button>
      <div
        id={panel}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div className="border-t border-hairline-soft px-5 pt-4 pb-5">
            <PasswordChangeForm stayAfterChange />
          </div>
        </div>
      </div>
    </section>
  );
}
