import { cn } from "@/lib/utils";
import type { HallBadge } from "@/types/hall-of-fame";

// The surname as an artisan seal (운하 2026-12-13): a gold letter in a double ring,
// a small vertical "다정" stamp over the bottom-right edge, and a faint mark behind
// the letter. The mark follows the yaml `badge:` field, never a name (the repo is public).
// 장인의 인장 같은 성씨 (운하 2026-12-13): 겹고리 안의 금빛 글자, 오른쪽 아래 가장자리에
// 걸친 작은 세로 "다정" 낙관, 글자 뒤의 희미한 무늬. 무늬는 이름이 아니라 yaml의
// `badge:`를 따른다 (저장소 공개).
export function Monogram({
  letter,
  badge = null,
  size,
  burst = 0,
  className,
}: {
  letter: string;
  badge?: HallBadge | null;
  size: "card" | "dialog";
  // Bumped by the creator badge's secret click: one spin and a gold shockwave.
  // 제작자 배지의 숨은 클릭이 올린다: 한 바퀴와 금빛 충격파.
  burst?: number;
  className?: string;
}) {
  return (
    <span aria-hidden data-seal={badge ?? "plain"} className={cn("relative inline-block shrink-0", className)}>
      {burst > 0 && <span key={`wave-${burst}`} data-seal-burst className="hall-shockwave" />}
      <span
        key={`seal-${burst}`}
        className={cn(
          "relative grid size-full place-items-center overflow-hidden rounded-full border border-[#E0B25B]/45 bg-[radial-gradient(circle_at_30%_25%,rgba(224,178,91,0.28),rgba(44,29,21,0.2)_70%)] font-heading font-bold text-[#F1CD86] shadow-[inset_0_0_24px_rgba(224,178,91,0.18)]",
          burst > 0 && "hall-seal-spin",
        )}
      >
        <Watermark badge={badge} />
        {/* Hairline inner ring: the second ring of a carved seal.
            가는 안쪽 고리: 새긴 인장의 두 번째 고리. */}
        <span className="pointer-events-none absolute inset-[6%] rounded-full ring-1 ring-[#E0B25B]/25 ring-inset" />
        {badge === "creator" && <span data-seal-sheen className="hall-seal-sheen pointer-events-none absolute inset-0" />}
        {badge === "creator" && <Sparkles />}
        <span className="relative">{letter}</span>
      </span>
      <Stamp size={size} />
    </span>
  );
}

// Gold dust drifting up inside the creator's seal, each grain on its own beat.
// 제작자 인장 안에서 피어오르는 금빛 먼지, 알갱이마다 박자가 다르다.
const DUST = [
  { left: "22%", top: "62%", delay: "0s" },
  { left: "70%", top: "30%", delay: "0.6s" },
  { left: "34%", top: "26%", delay: "1.3s" },
  { left: "78%", top: "64%", delay: "1.9s" },
  { left: "50%", top: "78%", delay: "2.4s" },
  { left: "14%", top: "40%", delay: "2.9s" },
];

function Sparkles() {
  return (
    <>
      {DUST.map((grain) => (
        <span
          key={grain.delay}
          data-seal-dust
          className="hall-sparkle"
          style={{ left: grain.left, top: grain.top, animationDelay: grain.delay }}
        />
      ))}
    </>
  );
}

// A tiny vermilion 낙관, tilted a little like a hand-pressed stamp.
// 손으로 찍은 듯 살짝 기운 작은 주홍 낙관.
function Stamp({ size }: { size: "card" | "dialog" }) {
  return (
    <span
      data-seal-stamp
      className={cn(
        "absolute right-0 bottom-0 flex rotate-[-6deg] flex-col items-center rounded-[3px] border border-[#F3D3B8]/40 bg-[#9C3B2B] font-heading leading-none font-bold text-[#FBE9D8] shadow-[0_1px_3px_rgba(0,0,0,0.45)]",
        size === "card" ? "translate-x-1 px-1 py-1 text-[10px]" : "translate-x-0.5 px-[3px] py-[3px] text-[8px]",
      )}
    >
      <span>다</span>
      <span>정</span>
    </span>
  );
}

function Watermark({ badge }: { badge: HallBadge | null }) {
  if (badge === "founder") {
    // A geometric gold crest: an eight-point star in nested octagons.
    // 금빛 기하 문장: 겹친 팔각 안의 여덟 꼭짓점 별.
    return (
      <svg
        data-seal-mark="crest"
        viewBox="0 0 100 100"
        className="absolute inset-0 size-full text-[#E0B25B] opacity-25"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      >
        <polygon points="50,10 78,22 90,50 78,78 50,90 22,78 10,50 22,22" />
        <polygon points="50,18 73,27 82,50 73,73 50,82 27,73 18,50 27,27" />
        <rect x="26" y="26" width="48" height="48" />
        <rect x="26" y="26" width="48" height="48" transform="rotate(45 50 50)" />
        <circle cx="50" cy="50" r="9" />
      </svg>
    );
  }
  if (badge === "creator") {
    // Code braces over a faint circuit grid.
    // 희미한 회로 격자 위의 코드 괄호.
    return (
      <svg
        data-seal-mark="code"
        viewBox="0 0 100 100"
        className="absolute inset-0 size-full text-[#E0B25B] opacity-25"
        fill="none"
        stroke="currentColor"
      >
        <g className="hall-circuit" strokeWidth="0.8">
          <path d="M14 34h22v-12h18M86 66H64v12H46M14 66h16v10M86 34H70V24" />
          <circle cx="54" cy="22" r="2" fill="currentColor" />
          <circle cx="46" cy="78" r="2" fill="currentColor" />
          <circle cx="30" cy="76" r="2" fill="currentColor" />
          <circle cx="70" cy="24" r="2" fill="currentColor" />
        </g>
        <g strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M34 30c-6 0-8 3-8 8v6c0 4-2 6-6 6 4 0 6 2 6 6v6c0 5 2 8 8 8" />
          <path d="M66 30c6 0 8 3 8 8v6c0 4 2 6 6 6-4 0-6 2-6 6v6c0 5-2 8-8 8" />
        </g>
      </svg>
    );
  }
  // Everyone else keeps the faint tea leaf.
  // 나머지는 희미한 찻잎 그대로.
  return (
    <svg
      data-seal-mark="leaf"
      viewBox="0 0 100 100"
      className="absolute inset-0 size-full text-[#E0B25B] opacity-15"
      fill="currentColor"
    >
      <path d="M50 12c18 14 22 40 0 76C28 52 32 26 50 12Z" />
      <path d="M50 20v62" stroke="#2C1D15" strokeWidth="2" />
    </svg>
  );
}
