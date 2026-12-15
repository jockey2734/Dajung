import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Our own font sizes from globals.css `@theme` (--text-*). tailwind-merge doesn't know
// them, so it read `text-body-sm` as a colour and dropped it whenever a real colour
// (`text-ink`) came later in the same cn() — that text fell back to the inherited size
// (2026-12-15). Keep this list in step with globals.css; utils.test.ts checks it.
// globals.css `@theme`의 우리 글자 크기(--text-*). tailwind-merge가 이걸 몰라서
// `text-body-sm`을 색으로 읽고, 같은 cn() 뒤쪽에 진짜 색(`text-ink`)이 오면 지웠다 — 그
// 글자는 물려받은 크기로 보였다 (2026-12-15). globals.css와 맞춰 둔다. utils.test.ts가
// 확인한다.
export const FONT_SIZES = [
  "display",
  "heading-1",
  "heading-2",
  "heading-3",
  "heading-4",
  "body-lg",
  "body",
  "body-medium",
  "body-sm",
  "body-sm-medium",
  "caption",
  "caption-bold",
  "micro",
  "micro-uppercase",
  "button",
  "mono",
]

const twMerge = extendTailwindMerge({ extend: { theme: { text: FONT_SIZES } } })

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
