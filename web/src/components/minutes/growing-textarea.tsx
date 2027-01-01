"use client";

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// A text box as tall as its text, with no measuring: a hidden copy of the text shares the
// grid cell and sets the height. Measuring scrollHeight gives 0 inside a hidden phone tab.
// 글만큼 자라는 입력칸. 재지 않는다: 숨은 사본이 같은 격자 칸에서 높이를 정한다. 숨은 휴대폰
// 탭 안에서는 scrollHeight가 0으로 나온다.
export function GrowingTextarea({
  className,
  wrapperClassName,
  value,
  ...props
}: Omit<ComponentProps<"textarea">, "value"> & { value: string; wrapperClassName?: string }) {
  const text = "col-start-1 row-start-1 w-full min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]";
  return (
    <div className={cn("grid min-w-0", wrapperClassName)}>
      {/* 16px on touch screens, as globals.css does for every field, or the heights differ.
          터치 화면에서는 globals.css가 모든 칸을 16px로 하므로 여기도 같아야 높이가 맞는다. */}
      <div aria-hidden className={cn(text, "invisible", className, "pointer-coarse:text-[16px]")}>
        {`${value}\u200b`}
      </div>
      <textarea
        rows={1}
        value={value}
        className={cn(text, "resize-none overflow-hidden bg-transparent outline-none", className)}
        {...props}
      />
    </div>
  );
}
