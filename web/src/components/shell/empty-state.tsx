import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// DESIGN.md `empty-state`: the walking tea-cup mascot on its own cream, a short
// line saying what is missing and a hint for what to do next. Used wherever a
// list is empty (files, pantry, info history, chat list). "sm" fits narrow
// spots like the chat sidebar.
// DESIGN.md `empty-state`: 크림 위 걷는 찻잔 마스코트 + 무엇이 없는지 한 줄 + 다음에
// 할 일 안내. 목록이 비면 쓴다 (자료·찻장·정보 기록·대화 목록). "sm"은 대화
// 사이드바처럼 좁은 자리용.
export function EmptyState({
  title,
  hint,
  size = "md",
  className,
}: {
  title: string;
  hint?: ReactNode;
  size?: "sm" | "md";
  className?: string;
}) {
  const px = size === "sm" ? 56 : 88;
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center gap-2 text-center",
        size === "sm" ? "px-3 py-6" : "px-6 py-10",
        className,
      )}
    >
      <Image
        src="/icons/mascot-512.png"
        alt=""
        width={px}
        height={px}
        // Dark: a little dimmer so the cream disc does not glare on walnut.
        // 어둠: 크림 원판이 호두색 위에서 눈부시지 않게 조금 어둡게.
        className="rounded-full dark:brightness-[0.86]"
      />
      <p className={cn("font-heading font-bold text-ink", size === "sm" ? "text-body-sm" : "text-heading-4")}>
        {title}
      </p>
      {hint && (
        <div className={cn("text-taupe", size === "sm" ? "text-caption" : "text-body-sm")}>{hint}</div>
      )}
    </div>
  );
}
