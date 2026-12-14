"use client";

import { useState } from "react";
import { ArchitectToast } from "@/components/hall/architect-toast";
import { type Burst, ConfettiBurst, makeBurst } from "@/components/hall/confetti-burst";
import { MeteorShower, makeShower, type Shower } from "@/components/hall/meteor-shower";
import { Monogram } from "@/components/hall/monogram";
import { SpecialBadge } from "@/components/hall/special-badge";
import { TiltCard } from "@/components/hall/tilt-card";
import { CATEGORY_LABELS, cohortLabel } from "@/lib/hall-of-fame";
import type { Inductee } from "@/types/hall-of-fame";

// The face of one card (2026-12-12): a big monogram instead of a photo, the 기수, the name, the title badge and one line.
// 카드 한 장의 앞면 (2026-12-12): 사진 대신 큰 모노그램, 기수, 이름, 별칭 배지,
// 한 줄 소개.
export function InducteeCard({
  inductee,
  still,
  onOpen,
}: {
  inductee: Inductee;
  still: boolean;
  onOpen: () => void;
}) {
  // Counts the creator badge's secret clicks; each one replays the seal and the toast.
  // 제작자 배지의 숨은 클릭 수. 누를 때마다 인장과 알림을 다시 튼다.
  const [burst, setBurst] = useState(0);
  const [confetti, setConfetti] = useState<Burst | null>(null);
  const [shower, setShower] = useState<Shower | null>(null);
  const secret =
    inductee.badge === "creator"
      ? (from: DOMRect) => {
          const shot = burst + 1;
          setBurst(shot);
          // Reduced motion keeps the toast and skips the particles and meteors.
          // 동작 줄이기는 알림만 남기고 조각과 유성우는 건너뛴다.
          if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
          setConfetti({
            shot,
            x: from.left + from.width / 2,
            y: from.top + from.height / 2,
            particles: makeBurst(),
          });
          setShower({ shot, meteors: makeShower(window.innerWidth, window.innerHeight) });
        }
      : undefined;
  return (
    <>
      <TiltCard
        label={`${inductee.name} · ${inductee.title}`}
        onOpen={onOpen}
        still={still}
        featured={inductee.featured}
        badge={inductee.badge ?? null}
      >
        <div className="flex items-center justify-between text-caption text-[#CDBBA0]">
          <span className="rounded-full border border-[#E0B25B]/30 px-2 py-0.5">
            {cohortLabel(inductee.cohort)}
          </span>
          {inductee.badge ? (
            <SpecialBadge badge={inductee.badge} onSecret={secret} />
          ) : (
            <span>{CATEGORY_LABELS[inductee.category]}</span>
          )}
        </div>
        <Monogram
          letter={inductee.monogram}
          badge={inductee.badge ?? null}
          size="card"
          burst={burst}
          className="mx-auto my-6 size-28 text-6xl"
        />
        <p className="text-center font-heading text-heading-3 font-bold text-[#FFF5DA]">
          {inductee.name}
        </p>
        <p className="mt-2 self-center rounded-full bg-[#E0B25B]/15 px-3 py-1 text-center text-caption-bold text-[#F1CD86]">
          {inductee.title}
        </p>
        <p className="mt-4 text-center text-body-sm text-[#CDBBA0]">{inductee.summary}</p>
        {/* Says the card opens, only on hover or keyboard focus (운하 2026-12-13). Its
            space is always kept, so the card never changes height; it fades and lifts in.
            카드가 열린다는 표시, 마우스를 올리거나 키보드 초점일 때만 (운하 2026-12-13).
            자리는 늘 잡혀 있어 카드 높이가 변하지 않고, 흐릿하게 떠오르며 나타난다. */}
        <span
          aria-hidden
          className="mt-auto translate-y-1 pt-4 text-center text-caption text-[#CDBBA0] opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-y-0 group-hover:opacity-70 group-focus-visible:translate-y-0 group-focus-visible:opacity-70"
        >
          자세히 보기 →
        </span>
      </TiltCard>
      {secret && <ArchitectToast shot={burst} />}
      {secret && <ConfettiBurst burst={confetti} />}
      {secret && <MeteorShower shower={shower} />}
    </>
  );
}
