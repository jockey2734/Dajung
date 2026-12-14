"use client";

import { useState, type PointerEvent, type ReactNode } from "react";
import { motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import type { HallBadge } from "@/types/hall-of-fame";

const SPRING = { stiffness: 220, damping: 22, mass: 0.6 };
// Everyone tilts gently; only the creator's secret-rare card tilts all the way and
// carries the foil (운하 2026-12-13).
// 모두 살짝 기울고, 제작자 SR 카드만 크게 기울며 포일을 단다 (운하 2026-12-13).
const TILT = { calm: { y: 4, x: 3 }, rare: { y: 14, x: 11 } };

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
  const rare = badge === "creator";
  const tilt = rare ? TILT.rare : TILT.calm;
  // Cursor position over the card, 0–1 on each axis; 0.5 is the centre.
  // 카드 위 커서 위치, 축마다 0–1. 0.5가 가운데.
  const pointerX = useMotionValue(0.5);
  const pointerY = useMotionValue(0.5);
  const x = useSpring(pointerX, SPRING);
  const y = useSpring(pointerY, SPRING);
  const rotateY = useTransform(x, [0, 1], [-tilt.y, tilt.y]);
  const rotateX = useTransform(y, [0, 1], [tilt.x, -tilt.x]);
  const glareX = useTransform(x, [0, 1], [0, 100]);
  const glareY = useTransform(y, [0, 1], [0, 100]);
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255, 236, 190, 0.32), transparent 55%)`;
  // The radial layer stays put; the rainbow band slides with the cursor.
  // 원형 층은 그대로, 무지개 띠는 커서를 따라 미끄러진다.
  const foilPosition = useMotionTemplate`0 0, ${glareX}% ${glareY}%`;
  // Gold-emerald-violet light pooled under the cursor, over a diagonal rainbow band.
  // 커서 아래 고인 금·에메랄드·보라 빛, 그 아래 대각선 무지개 띠.
  const foil = useMotionTemplate`radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255, 226, 150, 0.35), rgba(111, 201, 164, 0.22) 22%, rgba(185, 166, 232, 0.2) 40%, transparent 62%), linear-gradient(115deg, transparent 18%, rgba(224, 178, 91, 0.3) 34%, rgba(111, 201, 164, 0.28) 46%, rgba(185, 166, 232, 0.28) 56%, rgba(244, 184, 200, 0.22) 64%, transparent 80%)`;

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
          rare && "hall-holo-border",
          featured || badge === "founder"
            ? "border-[#E0B25B]/55 shadow-[0_0_40px_-8px_rgba(224,178,91,0.55)]"
            : "border-[#E0B25B]/20 shadow-[0_18px_40px_-20px_rgba(0,0,0,0.7)]",
          "hover:border-[#E0B25B]/70 hover:shadow-[0_0_48px_-6px_rgba(224,178,91,0.6)]",
        )}
      >
        {/* Text sits above the glare and foil so it stays crisp at every tilt (운하
            2026-12-15); a faint shadow holds it against the brightest sheen.
            글이 빛·포일 위에 있어 어느 각도에서도 또렷하다 (운하 2026-12-15). 가장 밝은
            반사에도 옅은 그림자가 글을 붙잡는다. */}
        <div className="relative z-10 flex flex-1 flex-col [text-shadow:0_1px_2px_rgba(0,0,0,0.35)]">
          {children}
        </div>
        {!still && (
          <>
            <motion.span
              aria-hidden
              className="pointer-events-none absolute inset-0 transition-opacity duration-300"
              style={{ background: glare, opacity: hover ? 1 : 0 }}
            />
            {rare && (
              <motion.span
                aria-hidden
                data-foil
                className="pointer-events-none absolute inset-0 mix-blend-color-dodge transition-opacity duration-300"
                style={{
                  backgroundImage: foil,
                  backgroundSize: "100% 100%, 220% 220%",
                  backgroundPosition: foilPosition,
                  opacity: hover ? 1 : 0,
                }}
              />
            )}
          </>
        )}
      </motion.button>
    </div>
  );
}
