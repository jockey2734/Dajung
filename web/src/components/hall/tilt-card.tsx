"use client";

import { useState, type PointerEvent, type ReactNode } from "react";
import { motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import type { HallBadge } from "@/types/hall-of-fame";

const SPRING = { stiffness: 220, damping: 22, mass: 0.6 };

// A collectible-card button (2026-12-12): with a mouse it tilts toward the cursor on
// a spring, a warm glare follows the cursor, and a foil sheen slides across. Touch
// screens and reduced motion get no tilt, only a gentle lift, so nothing moves on
// its own. The whole card is one button, so keyboard users open it with Enter.
// 수집 카드 버튼 (2026-12-12): 마우스를 올리면 스프링으로 커서 쪽으로 기울고, 따뜻한
// 반사광이 커서를 따라가며, 포일 광택이 미끄러진다. 터치 화면과 움직임 줄이기는 기울기
// 없이 살짝 떠오르기만 한다. 카드 전체가 한 버튼이라 키보드는 Enter로 연다.
export function TiltCard({
  children,
  label,
  onOpen,
  still,
  featured,
  badge = null,
}: {
  children: ReactNode;
  label: string;
  onOpen: () => void;
  still: boolean;
  featured: boolean;
  // creator: holographic border; founder: the warm-gold edge (운하 2026-12-13).
  // creator: 홀로그램 테두리, founder: 따뜻한 금빛 테두리 (운하 2026-12-13).
  badge?: HallBadge | null;
}) {
  const [hover, setHover] = useState(false);
  // Cursor position over the card, 0–1 on each axis; 0.5 is the centre.
  // 카드 위 커서 위치, 축마다 0–1. 0.5가 가운데.
  const pointerX = useMotionValue(0.5);
  const pointerY = useMotionValue(0.5);
  const x = useSpring(pointerX, SPRING);
  const y = useSpring(pointerY, SPRING);
  const rotateY = useTransform(x, [0, 1], [-11, 11]);
  const rotateX = useTransform(y, [0, 1], [9, -9]);
  const glareX = useTransform(x, [0, 1], [0, 100]);
  const glareY = useTransform(y, [0, 1], [0, 100]);
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255, 236, 190, 0.32), transparent 55%)`;
  const foilPosition = useMotionTemplate`${glareX}% ${glareY}%`;

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (still || event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    pointerX.set((event.clientX - box.left) / box.width);
    pointerY.set((event.clientY - box.top) / box.height);
  };
  const leave = () => {
    setHover(false);
    pointerX.set(0.5);
    pointerY.set(0.5);
  };

  return (
    <div className="h-full [perspective:900px]">
      <motion.button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={onOpen}
        onPointerEnter={(event) => {
          if (!still && event.pointerType === "mouse") setHover(true);
        }}
        onPointerMove={move}
        onPointerLeave={leave}
        whileHover={still ? undefined : { y: -6 }}
        whileFocus={{ y: -4 }}
        style={still ? undefined : { rotateX, rotateY, transformStyle: "preserve-3d" }}
        className={cn(
          "group relative flex h-full w-full flex-col overflow-hidden rounded-2xl border p-5 text-left",
          "bg-[linear-gradient(160deg,rgba(255,245,218,0.09),rgba(255,245,218,0.03))] backdrop-blur-md",
          "transition-[border-color,box-shadow] duration-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E0B25B]",
          badge === "creator" && "hall-holo-border",
          featured || badge === "founder"
            ? "border-[#E0B25B]/55 shadow-[0_0_40px_-8px_rgba(224,178,91,0.55)]"
            : "border-[#E0B25B]/20 shadow-[0_18px_40px_-20px_rgba(0,0,0,0.7)]",
          "hover:border-[#E0B25B]/70 hover:shadow-[0_0_48px_-6px_rgba(224,178,91,0.6)]",
        )}
      >
        {children}
        {!still && (
          <>
            <motion.span
              aria-hidden
              className="pointer-events-none absolute inset-0 transition-opacity duration-300"
              style={{ background: glare, opacity: hover ? 1 : 0 }}
            />
            <motion.span
              aria-hidden
              className="pointer-events-none absolute inset-0 mix-blend-color-dodge transition-opacity duration-300"
              style={{
                backgroundImage:
                  "linear-gradient(115deg, transparent 25%, rgba(255,214,140,0.22) 42%, rgba(176,196,255,0.18) 50%, rgba(255,182,214,0.18) 58%, transparent 75%)",
                backgroundSize: "220% 220%",
                backgroundPosition: foilPosition,
                opacity: hover ? 0.9 : 0,
              }}
            />
          </>
        )}
      </motion.button>
    </div>
  );
}
