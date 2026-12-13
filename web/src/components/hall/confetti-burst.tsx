"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";

const COUNT = 28;
const LIFE_MS = 1700;
const COLORS = ["#F1CD86", "#E0B25B", "#FFF1C9", "#6FC9A4", "#9FE0C4"];

export type Particle = {
  id: number;
  // Where it lands relative to the origin, in px, after rising and falling.
  // 떠올랐다 떨어진 뒤 출발점에서 떨어진 거리, px.
  dx: number;
  rise: number;
  fall: number;
  spin: number;
  color: string;
  confetti: boolean;
  delay: number;
  duration: number;
};

// One burst of gold, emerald and warm-white bits, thrown mostly upward, then pulled
// down by gravity while fading. Made in the click handler, never during render.
// 금·에메랄드·따뜻한 흰빛 조각 한 번. 주로 위로 던져졌다가 중력에 끌려 내려오며
// 사라진다. 렌더 중이 아니라 클릭 처리에서 만든다.
export function makeBurst(random: () => number = Math.random): Particle[] {
  return Array.from({ length: COUNT }, (_, id) => {
    // Angles fan out above the badge, with a few thrown sideways.
    // 배지 위로 부채꼴로 퍼지고, 몇 개는 옆으로 던진다.
    const angle = (-90 + (random() - 0.5) * 200) * (Math.PI / 180);
    const speed = 70 + random() * 110;
    return {
      id,
      dx: Math.cos(angle) * speed,
      rise: Math.sin(angle) * speed,
      fall: 90 + random() * 80,
      spin: (random() - 0.5) * 720,
      color: COLORS[Math.floor(random() * COLORS.length)],
      confetti: random() < 0.55,
      delay: random() * 0.08,
      duration: 1.1 + random() * 0.45,
    };
  });
}

export type Burst = { shot: number; x: number; y: number; particles: Particle[] };

// Portalled to <body> like the toast: the card clips its overflow and sits in
// transformed elements, so the burst would be cut off or misplaced inside it.
// 알림처럼 <body>로 옮겨 그린다: 카드는 넘침을 자르고 transform된 요소 안이라,
// 안에 두면 잘리거나 자리가 틀어진다.
export function ConfettiBurst({ burst }: { burst: Burst | null }) {
  const [shown, setShown] = useState<Burst | null>(null);

  useEffect(() => {
    if (!burst) return;
    setShown(burst);
    const timer = setTimeout(() => setShown(null), LIFE_MS);
    return () => clearTimeout(timer);
  }, [burst]);

  if (!shown) return null;
  return createPortal(
    <div
      key={shown.shot}
      aria-hidden
      data-confetti
      className="pointer-events-none fixed z-50"
      style={{ left: shown.x, top: shown.y }}
    >
      {shown.particles.map((p) => (
        // Pure CSS keyframes (.hall-confetti) read each bit's path from custom properties.
        // 순수 CSS 키프레임(.hall-confetti)이 조각마다 경로를 사용자 속성에서 읽는다.
        <span
          key={p.id}
          data-particle
          className="hall-confetti absolute block"
          style={
            {
              width: p.confetti ? 7 : 4,
              height: p.confetti ? 3 : 4,
              marginLeft: p.confetti ? -3.5 : -2,
              marginTop: p.confetti ? -1.5 : -2,
              borderRadius: p.confetti ? 1 : 9999,
              background: p.color,
              boxShadow: p.confetti ? undefined : `0 0 6px 1px ${p.color}`,
              animationDuration: `${p.duration}s`,
              animationDelay: `${p.delay}s`,
              "--dx": `${p.dx}px`,
              "--rise": `${p.rise}px`,
              "--fall": `${p.fall}px`,
              "--spin": `${p.spin}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>,
    document.body,
  );
}
