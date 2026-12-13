"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";

const LIFE_MS = 2600;
const MASCOT = "/icons/mascot-192.png";

export type Meteor = {
  id: number;
  // Start point in px from the viewport's top-left, and the trip in px.
  // 화면 왼쪽 위에서 잰 출발점(px)과 이동 거리(px).
  left: number;
  top: number;
  tx: number;
  ty: number;
  size: number;
  tilt: number;
  // Direction the tail points (back toward where it came from), in degrees.
  // 꼬리가 향하는 방향(온 쪽), 도.
  tail: number;
  delay: number;
  duration: number;
};

export type Shower = { shot: number; meteors: Meteor[] };

// The club mascot as a meteor shower (유성우, 운하 2026-12-13): 10–14 mascots enter
// at the top right and cross the whole screen toward the bottom left, all on about
// the same slant, each with its own size, tilt and start. Made in the click
// handler, never during render, so the screen size is read once.
// 동아리 마스코트 유성우 (운하 2026-12-13): 마스코트 10–14개가 오른쪽 위에서 들어와
// 화면 전체를 가로질러 왼쪽 아래로 간다. 기울기는 거의 같고 크기·기울임·출발은
// 제각각. 렌더 중이 아니라 클릭 처리에서 만들어 화면 크기를 한 번만 읽는다.
export function makeShower(width: number, height: number, random: () => number = Math.random): Meteor[] {
  const count = 10 + Math.floor(random() * 5);
  const distance = Math.hypot(width, height) * 1.15;
  return Array.from({ length: count }, (_, id) => {
    // 30–40° below the leftward horizontal.
    // 왼쪽 수평에서 아래로 30–40°.
    const slant = (30 + random() * 10) * (Math.PI / 180);
    return {
      id,
      left: width * (0.3 + random() * 0.85),
      top: height * (-0.3 + random() * 0.45),
      tx: -Math.cos(slant) * distance,
      ty: Math.sin(slant) * distance,
      size: Math.round(24 + random() * 24),
      tilt: Math.round((random() - 0.5) * 40),
      tail: -(slant * 180) / Math.PI,
      delay: random() * 0.9,
      duration: 1.2 + random() * 0.4,
    };
  });
}

// A fixed overlay over the whole screen, portalled to <body> and never clickable.
// 화면 전체를 덮는 고정 층. <body>로 옮겨 그리고 클릭을 받지 않는다.
export function MeteorShower({ shower }: { shower: Shower | null }) {
  const [shown, setShown] = useState<Shower | null>(null);

  useEffect(() => {
    if (!shower) return;
    setShown(shower);
    const timer = setTimeout(() => setShown(null), LIFE_MS);
    return () => clearTimeout(timer);
  }, [shower]);

  if (!shown) return null;
  return createPortal(
    <div
      key={shown.shot}
      aria-hidden
      data-meteors
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
      {shown.meteors.map((m) => (
        <span
          key={m.id}
          data-meteor
          className="hall-meteor absolute block"
          style={
            {
              left: m.left,
              top: m.top,
              animationDuration: `${m.duration}s`,
              animationDelay: `${m.delay}s`,
              "--tx": `${m.tx}px`,
              "--ty": `${m.ty}px`,
            } as CSSProperties
          }
        >
          {/* Golden-cream comet tail, pointing back up the path.
              금빛 크림색 혜성 꼬리, 지나온 길 쪽을 향한다. */}
          <span
            className="hall-meteor-tail absolute top-0 left-0 block origin-left rounded-full"
            style={{
              width: m.size * 4.5,
              height: Math.max(4, m.size * 0.32),
              marginTop: -Math.max(2, m.size * 0.16),
              transform: `rotate(${m.tail}deg)`,
            }}
          />
          <Image
            src={MASCOT}
            alt=""
            width={m.size}
            height={m.size}
            unoptimized
            // The mascot PNG has no transparency, so it flies as a round gold-rimmed medallion.
            // 마스코트 PNG는 투명 배경이 없어 금테 두른 둥근 메달로 날린다.
            className="hall-meteor-head absolute max-w-none rounded-full border-[1.5px] border-[#F1CD86]"
            style={{
              left: -m.size / 2,
              top: -m.size / 2,
              transform: `rotate(${m.tilt}deg)`,
            }}
          />
        </span>
      ))}
    </div>,
    document.body,
  );
}
