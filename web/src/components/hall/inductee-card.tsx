"use client";

import { TiltCard } from "@/components/hall/tilt-card";
import { CATEGORY_LABELS, joinedLabel } from "@/lib/hall-of-fame";
import type { Inductee } from "@/types/hall-of-fame";

// The face of one card (2026-12-12): a big monogram instead of a photo, the joined
// semester, the name, the title badge and one line.
// 카드 한 장의 앞면 (2026-12-12): 사진 대신 큰 모노그램, 입부 학기, 이름, 별칭 배지,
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
  return (
    <TiltCard
      label={`${inductee.name} · ${inductee.title}`}
      onOpen={onOpen}
      still={still}
      featured={inductee.featured}
    >
      <div className="flex items-center justify-between text-caption text-[#CDBBA0]">
        <span className="rounded-full border border-[#E0B25B]/30 px-2 py-0.5">
          {joinedLabel(inductee.joined)}
        </span>
        <span>{CATEGORY_LABELS[inductee.category]}</span>
      </div>
      <Monogram letter={inductee.monogram} className="mx-auto my-6 size-28 text-6xl" />
      <p className="text-center font-heading text-heading-3 font-bold text-[#FFF5DA]">
        {inductee.name}
      </p>
      <p className="mt-2 self-center rounded-full bg-[#E0B25B]/15 px-3 py-1 text-center text-caption-bold text-[#F1CD86]">
        {inductee.title}
      </p>
      <p className="mt-4 text-center text-body-sm text-[#CDBBA0]">{inductee.summary}</p>
    </TiltCard>
  );
}

// A gold letter in a ring over a faint tea-leaf pattern.
// 희미한 찻잎 무늬 위, 고리 안의 금빛 글자.
export function Monogram({ letter, className }: { letter: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={`relative grid place-items-center rounded-full border border-[#E0B25B]/45 bg-[radial-gradient(circle_at_30%_25%,rgba(224,178,91,0.28),rgba(44,29,21,0.2)_70%)] font-heading font-bold text-[#F1CD86] shadow-[inset_0_0_24px_rgba(224,178,91,0.18)] ${className ?? ""}`}
    >
      <svg
        viewBox="0 0 100 100"
        className="absolute inset-0 size-full text-[#E0B25B] opacity-15"
        fill="currentColor"
      >
        <path d="M50 12c18 14 22 40 0 76C28 52 32 26 50 12Z" />
        <path d="M50 20v62" stroke="#2C1D15" strokeWidth="2" />
      </svg>
      <span className="relative">{letter}</span>
    </span>
  );
}
