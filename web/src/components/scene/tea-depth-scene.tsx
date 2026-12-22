"use client";

import { useEffect, useState } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";

// Same spring as the hall-of-fame TiltCard, so tilting feels the same across the app.
// 명예의 전당 TiltCard와 같은 스프링이라 앱 어디서나 기울기 느낌이 같다.
const SPRING = { stiffness: 220, damping: 22, mass: 0.6 };
// The quiet scene behind the sign-in card tilts at most this many degrees.
// 로그인 카드 뒤 조용한 장면은 이만큼까지만 기운다.
const QUIET_TILT = { y: 2, x: 1.5 };

type LeafTone = "green" | "aged";

interface Leaf {
  left: string;
  top: string;
  size: number;
  rotate: number;
  tone: LeafTone;
}

// Four small leaves around the card, at the scene's nearest depth.
// 카드 둘레의 작은 찻잎 넷, 장면에서 가장 가까운 깊이.
const QUIET_LEAVES: readonly Leaf[] = [
  { left: "12%", top: "68%", size: 40, rotate: -24, tone: "green" },
  { left: "84%", top: "26%", size: 34, rotate: 38, tone: "aged" },
  { left: "76%", top: "80%", size: 28, rotate: 142, tone: "green" },
  { left: "20%", top: "18%", size: 30, rotate: 206, tone: "aged" },
];

// Typing into a field stops the tilt, so nothing moves while someone signs in.
// 입력칸에 쓰는 동안은 기울기를 멈춰, 로그인하는 사이 아무것도 움직이지 않게 한다.
export function isTextField(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  );
}

// The tea-house depth scene (운하 brief, 2026-12-23): paper layers at different depths
// — two 주련 hanja columns like the couplets on a hanok's pillars and a few tea leaves.
// The welcome page adds steam; behind the sign-in card the card would cover it.
// With a mouse the whole scene turns a little toward the cursor, so near layers shift
// more than far ones. Touch screens, reduced motion and a focused field get a still
// picture. Purely decorative: hidden from screen readers and clicks.
// 찻자리 깊이 장면 (운하 브리프, 2026-12-23): 깊이가 다른 종이 층 — 한옥 기둥의 주련처럼
// 선 한자 두 줄과 찻잎 몇 장. 김은 첫 화면에서 더한다(로그인 카드 뒤에선 카드가 가린다).
// 마우스를 쓰면 장면 전체가 커서 쪽으로 살짝 돌아 가까운 층이 먼 층보다 더 움직인다.
// 터치 화면·동작 줄이기·입력 중에는 멈춘 그림이다. 꾸밈일 뿐이라 화면 읽기 프로그램과
// 클릭에서 숨긴다.
export function TeaDepthScene({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const [finePointer, setFinePointer] = useState(false);
  const [typing, setTyping] = useState(false);
  // Cursor position across the window, 0–1 on each axis; 0.5 is the centre.
  // 창 안 커서 위치, 축마다 0–1. 0.5가 가운데.
  const pointerX = useMotionValue(0.5);
  const pointerY = useMotionValue(0.5);
  const x = useSpring(pointerX, SPRING);
  const y = useSpring(pointerY, SPRING);
  const rotateY = useTransform(x, [0, 1], [-QUIET_TILT.y, QUIET_TILT.y]);
  const rotateX = useTransform(y, [0, 1], [QUIET_TILT.x, -QUIET_TILT.x]);
  const tilts = finePointer && !reduce;

  useEffect(() => {
    const query = window.matchMedia?.("(pointer: fine)");
    if (!query) return;
    const update = () => setFinePointer(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    setTyping(isTextField(document.activeElement));
    const onFocusIn = (event: FocusEvent) => setTyping(isTextField(event.target));
    const onFocusOut = (event: FocusEvent) => setTyping(isTextField(event.relatedTarget));
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  useEffect(() => {
    const centre = () => {
      pointerX.set(0.5);
      pointerY.set(0.5);
    };
    // While typing the scene springs back to flat and stops listening.
    // 입력 중에는 장면이 스프링으로 평평하게 돌아오고 듣기를 멈춘다.
    if (!tilts || typing) {
      centre();
      return;
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointerX.set(event.clientX / window.innerWidth);
      pointerY.set(event.clientY / window.innerHeight);
    };
    const onLeave = (event: MouseEvent) => {
      if (event.relatedTarget === null) centre();
    };
    window.addEventListener("pointermove", onMove);
    document.addEventListener("mouseout", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("mouseout", onLeave);
    };
  }, [tilts, typing, pointerX, pointerY]);

  return (
    <div
      aria-hidden
      data-tea-scene
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 overflow-hidden [perspective:1200px]",
        className,
      )}
    >
      {/* 8% larger than the screen so a tilt never shows an empty edge.
          기울어도 빈 가장자리가 드러나지 않게 화면보다 8% 크게 깐다. */}
      <motion.div
        data-tea-scene-tilt
        className="absolute -inset-[4%] [transform-style:preserve-3d]"
        style={tilts ? { rotateX, rotateY } : undefined}
      >
        <div className="absolute inset-0 [transform:translateZ(-120px)]">
          <Couplet text="茶正" className="left-[8%] lg:left-[14%]" />
          <Couplet text="多情" className="right-[8%] lg:right-[14%]" />
        </div>
        <div className="absolute inset-0 [transform:translateZ(60px)]">
          {QUIET_LEAVES.map((leaf) => (
            <TeaLeaf key={`${leaf.left}-${leaf.top}`} leaf={leaf} />
          ))}
        </div>
      </motion.div>
    </div>
  );
}

function Couplet({ text, className }: { text: string; className: string }) {
  return (
    <span
      data-couplet
      className={cn(
        "absolute top-1/2 -translate-y-1/2 font-heading text-[clamp(4rem,9vw,8.5rem)] leading-none tracking-[0.3em] text-scene-hanja [writing-mode:vertical-rl]",
        className,
      )}
    >
      {text}
    </span>
  );
}

function TeaLeaf({ leaf }: { leaf: Leaf }) {
  return (
    <svg
      data-leaf
      viewBox="0 0 40 40"
      width={leaf.size}
      height={leaf.size}
      className={cn(
        "absolute",
        leaf.tone === "green" ? "text-scene-leaf" : "text-scene-leaf-aged",
      )}
      style={{ left: leaf.left, top: leaf.top, rotate: `${leaf.rotate}deg` }}
    >
      <path d="M20 2C34 10 36 28 20 38C4 28 6 10 20 2Z" fill="currentColor" />
      <path d="M20 7V33" className="stroke-room" strokeWidth={1.2} strokeLinecap="round" />
    </svg>
  );
}
