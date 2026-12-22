"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { ChevronDown, Pause, Play } from "lucide-react";
import { Steam, TeaLeaf, useSceneTilt, type Leaf } from "@/components/scene/tea-depth-scene";
import { cn } from "@/lib/utils";
import { welcomeDayKey, welcomeSeenCookie } from "@/lib/welcome";

// The welcome scene turns further than the quiet one behind the sign-in card.
// 첫 화면 장면은 로그인 카드 뒤 조용한 장면보다 더 크게 돈다.
const FULL_TILT = { y: 6, x: 4 };

// Six leaves spread around the hero, clear of the centre column.
// 가운데 줄을 비켜 첫 화면 둘레에 흩은 찻잎 여섯.
const HERO_LEAVES: readonly Leaf[] = [
  { left: "10%", top: "22%", size: 44, rotate: 200, tone: "aged" },
  { left: "16%", top: "70%", size: 52, rotate: -28, tone: "green" },
  { left: "30%", top: "88%", size: 30, rotate: 120, tone: "aged" },
  { left: "84%", top: "18%", size: 38, rotate: 36, tone: "green" },
  { left: "80%", top: "62%", size: 46, rotate: 150, tone: "aged" },
  { left: "68%", top: "84%", size: 32, rotate: -60, tone: "green" },
];

// The 들어가기 link, used in the hero and again under the rooms.
// 들어가기 링크. 첫 화면과 방 타일 아래에서 같이 쓴다.
export const ENTER_LINK =
  "inline-flex h-11 items-center justify-center rounded-xl bg-primary px-8 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

const ROUND_ICON_BUTTON =
  "grid size-11 place-items-center rounded-full text-mocha transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * The welcome hero (운하 brief, 2026-12-23): a tea-house scene in depth behind the
 * mascot — 茶正多情 at the back, slow steam in the middle, leaves in front. A mouse
 * turns the scene toward the cursor; on phones the layers slide at different speeds as
 * the page scrolls; reduced motion shows one still picture. Showing it marks today's
 * welcome as seen on this device.
 *
 * 첫 화면 히어로 (운하 브리프, 2026-12-23): 마스코트 뒤의 깊은 찻자리 — 맨 뒤 茶正多情,
 * 가운데 느린 김, 앞쪽 찻잎. 마우스면 장면이 커서 쪽으로 돌고, 휴대폰은 스크롤할 때 층이
 * 다른 속도로 밀리며, 동작 줄이기는 멈춘 그림 한 장이다. 보여 주면 이 기기에서 오늘 첫
 * 화면을 봤다고 적는다.
 */
export function WelcomeHero({ roomsId }: { roomsId: string }) {
  const reduce = useReducedMotion();
  const { tilts, rotateX, rotateY } = useSceneTilt(FULL_TILT);
  const [steamPaused, setSteamPaused] = useState(false);
  // Phones: the back layer moves at 0.3 of the scroll and the middle at 0.6, so the
  // page slides past them (offsets are what the layer keeps of the scroll distance).
  // 휴대폰: 뒤 층은 스크롤의 0.3, 가운데는 0.6 속도로 움직여 페이지가 그 위로 지나간다
  // (값은 층이 스크롤 거리 중 남겨 두는 몫).
  const { scrollY } = useScroll();
  const backY = useTransform(scrollY, [0, 800], [0, 560]);
  const middleY = useTransform(scrollY, [0, 800], [0, 320]);
  const parallax = !tilts && !reduce;

  useEffect(() => {
    document.cookie = welcomeSeenCookie(welcomeDayKey(), window.location.protocol === "https:");
  }, []);

  const toRooms = () =>
    document
      .getElementById(roomsId)
      ?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });

  return (
    <section
      data-welcome-hero
      className="relative isolate flex min-h-[100svh] flex-col items-center justify-center overflow-hidden px-6 pt-16 pb-24 text-center"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 -z-10 size-[min(1100px,140vw)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(224,178,91,0.22)_0%,rgba(160,150,90,0.08)_40%,transparent_70%)]"
      />
      <div
        aria-hidden
        data-tea-scene
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden [perspective:1200px]"
      >
        {/* 8% larger than the screen so a tilt never shows an empty edge.
            기울어도 빈 가장자리가 드러나지 않게 화면보다 8% 크게 깐다. */}
        <motion.div
          data-tea-scene-tilt
          className="absolute -inset-[4%] [transform-style:preserve-3d]"
          style={tilts ? { rotateX, rotateY } : undefined}
        >
          <motion.div
            className="absolute inset-0"
            style={{ z: -200, y: parallax ? backY : 0 }}
          >
            <span
              data-hanja-line
              className="absolute top-[22%] left-1/2 -translate-x-1/2 -translate-y-1/2 font-heading text-[clamp(5rem,18vw,14rem)] leading-none tracking-[0.12em] whitespace-nowrap text-scene-hanja"
            >
              茶正多情
            </span>
          </motion.div>
          <motion.div
            className="absolute inset-0"
            style={{ z: -80, y: parallax ? middleY : 0 }}
          >
            <Steam
              drift
              paused={steamPaused}
              className="absolute top-[calc(50%-22rem)] left-1/2 h-[13rem] -translate-x-1/2"
            />
          </motion.div>
          <motion.div className="absolute inset-0" style={{ z: 40 }}>
            {HERO_LEAVES.map((leaf) => (
              <TeaLeaf key={`${leaf.left}-${leaf.top}`} leaf={leaf} />
            ))}
          </motion.div>
        </motion.div>
      </div>

      <div className="flex flex-col items-center gap-4">
        {/* The medallion turns with the scene like a coin catching the light.
            메달은 빛을 받는 동전처럼 장면과 함께 돈다. */}
        <div className="[perspective:800px]">
          <motion.span
            data-mascot-medallion
            className="grid size-[120px] place-items-center overflow-hidden rounded-full border-[1.5px] border-medallion-rim/70 bg-cream shadow-[0_2px_10px_rgba(61,46,30,0.08)] sm:size-[160px]"
            style={tilts ? { rotateX, rotateY } : undefined}
          >
            <Image
              src="/icons/mascot-512.png"
              alt="다정 마스코트"
              width={160}
              height={160}
              unoptimized
              className="size-full dark:brightness-[0.86]"
            />
          </motion.span>
        </div>
        <h1 className="text-display text-ink">다정 AI</h1>
        <p className="text-body-sm text-mocha">성균관대학교 커피·차 동아리 다정 전용 AI</p>
        <Link href="/chat" className={cn(ENTER_LINK, "mt-4")}>
          들어가기
        </Link>
      </div>

      <button
        type="button"
        onClick={toRooms}
        aria-label="방 둘러보기로 내려가기"
        className={cn(ROUND_ICON_BUTTON, "absolute bottom-6 left-1/2 -translate-x-1/2")}
      >
        <ChevronDown aria-hidden className="size-6" />
      </button>
      {/* The steam loops for longer than five seconds, so it gets a stop button
          (WCAG 2.2.2). Reduced motion never starts it, so CSS hides the button there;
          rendering it always keeps the server and browser HTML the same.
          김은 5초 넘게 반복되므로 멈춤 버튼을 둔다 (WCAG 2.2.2). 동작 줄이기에선 처음부터
          움직이지 않아 CSS로 숨긴다. 늘 그려 두어 서버와 브라우저 HTML이 같게 한다. */}
      <button
        type="button"
        onClick={() => setSteamPaused((paused) => !paused)}
        aria-pressed={steamPaused}
        aria-label="김 움직임 멈추기"
        title="김 움직임 멈추기"
        className={cn(
          ROUND_ICON_BUTTON,
          "absolute right-4 bottom-6 text-taupe motion-reduce:hidden",
        )}
      >
        {steamPaused ? (
          <Play aria-hidden className="size-4" />
        ) : (
          <Pause aria-hidden className="size-4" />
        )}
      </button>
    </section>
  );
}
