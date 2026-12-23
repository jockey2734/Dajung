"use client";

import Image from "next/image";
import { motion, type MotionValue } from "motion/react";
import { cn } from "@/lib/utils";

/**
 * The mascot in a round gold-rimmed medallion, shared by the welcome page and the
 * new-chat screen (운하 brief, 2026-12-23). Pass `tilt` to turn it with a scene, like
 * a coin catching the light; leave it out to keep it flat. `className` sets the size.
 *
 * 금테 둥근 메달 속 마스코트. 첫 화면과 새 채팅 화면이 같이 쓴다 (운하 브리프, 2026-12-23).
 * `tilt`를 주면 빛을 받는 동전처럼 장면과 함께 돌고, 빼면 평평하다. 크기는 `className`.
 */
export function MascotMedallion({
  className,
  tilt,
}: {
  className: string;
  tilt?: { rotateX: MotionValue<number>; rotateY: MotionValue<number> };
}) {
  return (
    <motion.span
      data-mascot-medallion
      className={cn(
        "grid place-items-center overflow-hidden rounded-full border-[1.5px] border-medallion-rim/70 bg-cream shadow-[0_2px_10px_rgba(61,46,30,0.08)]",
        className,
      )}
      style={tilt}
    >
      {/* unoptimized — see top-bar.tsx: no sharp in the standalone image. The 512px
          source stays sharp at every medallion size.
          unoptimized — top-bar.tsx 참고: standalone 이미지에 sharp 없음. 512px 원본이라
          어느 메달 크기에서도 선명하다. */}
      <Image
        src="/icons/mascot-512.png"
        alt="다정 마스코트"
        width={160}
        height={160}
        unoptimized
        className="size-full dark:brightness-[0.86]"
      />
    </motion.span>
  );
}
