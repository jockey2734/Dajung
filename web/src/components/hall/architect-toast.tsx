"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkle } from "lucide-react";

const SHOWN_MS = 3200;

// The creator badge's reward (운하 2026-12-13). Portalled to <body>: the cards sit in
// transformed elements, where position: fixed would stick to the card, not the screen.
// 제작자 배지의 보상 (운하 2026-12-13). <body>로 옮겨 그린다: 카드는 transform된 요소
// 안에 있어 position: fixed가 화면이 아니라 카드에 붙는다.
// On phones it floats above the bottom tab bar (4rem) and the iPhone home bar.
// 휴대폰에서는 아래 탭 바(4rem)와 아이폰 홈 바 위에 뜬다.
export function ArchitectToast({ shot }: { shot: number }) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (shot === 0) return;
    setShown(shot);
    const timer = setTimeout(() => setShown(0), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shot]);

  if (shown === 0) return null;
  return createPortal(
    <div
      key={shown}
      role="status"
      className="hall-toast fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 sm:bottom-8 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#E0B25B]/60 bg-[#1E140E]/95 px-4 py-2 text-caption-bold whitespace-nowrap shadow-[0_0_32px_-4px_rgba(224,178,91,0.7)] backdrop-blur-md"
    >
      <Sparkle aria-hidden className="size-3.5 fill-[#F1CD86] text-[#F1CD86]" />
      <span className="hall-shimmer-text tracking-wide">SYSTEM ARCHITECT · 다정 AI 설계 및 개발</span>
    </div>,
    document.body,
  );
}
