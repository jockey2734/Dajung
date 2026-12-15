"use client";

import { useId, type ReactNode } from "react";

import { cakeStage, type CakeStage } from "@/lib/pantry-skins";
import type { PantryRemainingPct } from "@/types/pantry";

const STAGE_LABEL: Record<CakeStage, string> = {
  wrapped: "포장된 병차",
  peeled: "포장을 벗긴 병차",
  cut: "한쪽을 떼어 낸 병차",
  chunks: "조각만 남은 병차",
  empty: "빈 포장지",
};

// Radial folds of the cotton wrapper, gathered at the centre like the pleats on a
// real cake's back.
// 면지 포장의 방사형 주름. 실제 병차 뒷면 주름처럼 가운데로 모인다.
const FOLDS = Array.from({ length: 14 }, (_, i) => (i * Math.PI * 2) / 14);

function Folds({ r }: { r: number }) {
  return (
    <g className="stroke-cake-paper-shade" strokeWidth="0.9" strokeLinecap="round" opacity="0.75">
      {FOLDS.map((angle) => (
        <path
          key={angle}
          d={`M${80 + Math.cos(angle) * 9} ${60 + Math.sin(angle) * 9} L${80 + Math.cos(angle + 0.08) * r} ${60 + Math.sin(angle + 0.08) * r}`}
        />
      ))}
      <circle cx="80" cy="60" r="49" fill="none" strokeDasharray="1.5 4.5" />
    </g>
  );
}

// The vermilion square seal on the wrapper (a plain mark, no real maker's chop).
// 포장지의 붉은 네모 인장 (실제 제조사 인장이 아닌 단순한 표시).
function Seal({ x, y, size = 13 }: { x: number; y: number; size?: number }) {
  return (
    <g data-cake-seal="">
      <rect x={x} y={y} width={size} height={size} rx="1.2" className="fill-cake-seal" opacity="0.92" />
      <path
        d={`M${x + 3} ${y + 3.5} h${size - 6} M${x + 3} ${y + size / 2} h${size - 6} M${x + 3} ${y + size - 3.5} h${size - 6} M${x + size / 2} ${y + 3} v${size - 6}`}
        className="stroke-cake-paper"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </g>
  );
}

// A few faint printed lines under the seal, like the wrapper's tea name.
// 인장 아래 옅게 인쇄된 줄 몇 개 (포장지의 차 이름처럼).
function Print() {
  return (
    <g className="stroke-cake-seal" strokeWidth="1.2" strokeLinecap="round" opacity="0.4" strokeDasharray="2.2 1.6">
      <path d="M62 34 Q80 30 98 34" />
      <path d="M66 40 Q80 37 94 40" />
    </g>
  );
}

// The folded wrapper lying on the ledge, used once the cake is mostly gone.
// 병차가 거의 사라진 뒤 받침에 놓인 접힌 포장지.
function FoldedWrapper() {
  return (
    <g data-cake-wrapper="">
      <path
        d="M18 114 L30 88 Q78 76 126 84 L144 114 Z"
        className="fill-cake-paper stroke-cake-paper-shade"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path d="M30 88 L46 114 M126 84 L112 114 M64 80 L70 114 M96 79 L92 114" className="stroke-cake-paper-shade" strokeWidth="0.8" opacity="0.8" />
      <Seal x={73} y={91} size={11} />
    </g>
  );
}

function Chunk({ d, fill }: { d: string; fill: string }) {
  return <path d={d} fill={fill} className="stroke-cake-tea" strokeWidth="0.8" strokeLinejoin="round" />;
}

// Each cake passes its own pattern and clip ids, so several cakes on one shelf never
// share or clash ids.
// 병차마다 제 무늬·자르기 id를 넘겨, 한 선반의 여러 병차가 id를 나눠 쓰거나 부딪치지 않는다.
function StageArt({ stage, tea, cake }: { stage: CakeStage; tea: string; cake: string }) {
  const teaFill = `url(#${tea})`;
  switch (stage) {
    case "wrapped":
      return (
        <g>
          <circle cx="80" cy="60" r="54" className="fill-cake-paper stroke-cake-paper-shade" strokeWidth="1.2" />
          <Folds r={53} />
          <ellipse cx="80" cy="60" rx="7" ry="6" className="fill-cake-paper-shade" opacity="0.55" />
          <Seal x={73.5} y={14} />
          <Print />
        </g>
      );
    case "peeled":
      return (
        <g>
          <circle cx="80" cy="60" r="54" fill={teaFill} className="stroke-cake-tea" strokeWidth="1.2" />
          {/* Paper still on the left; the right side peeled back in a curl.
              왼쪽은 아직 종이, 오른쪽은 말려 벗겨졌다. */}
          <g clipPath={`url(#${cake})`}>
            <path
              d="M0 0 H94 L101 18 L95 36 L104 56 L97 78 L103 98 L96 124 H0 Z"
              className="fill-cake-paper stroke-cake-paper-shade"
              strokeWidth="1"
            />
            <Folds r={53} />
          </g>
          <path
            d="M96 16 Q122 14 134 40 Q126 50 114 46 Q104 32 99 30 Z"
            className="fill-cake-paper-shade stroke-cake-paper-shade"
            strokeWidth="0.8"
          />
          <path d="M100 22 Q118 22 128 38" className="stroke-cake-paper" strokeWidth="1" fill="none" opacity="0.8" />
          <Seal x={70} y={14} />
        </g>
      );
    case "cut":
      return (
        <g>
          <path
            d="M18 100 Q14 82 22 70 L44 108 Q32 110 18 100 Z"
            className="fill-cake-paper stroke-cake-paper-shade"
            strokeWidth="0.9"
          />
          {/* The cake with a jagged wedge pried out of the upper right edge.
              오른쪽 위 가장자리에서 들쭉날쭉한 쐐기를 떼어 낸 병차. */}
          <path
            data-cake-break=""
            d="M89.4 6.8 A54 54 0 1 0 130.7 41.5 L121 43 L116 49 L109 44 L103 47 L100 38 L95 33 L98 24 L92 18 L94 11 Z"
            fill={teaFill}
            className="stroke-cake-tea"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <g className="stroke-cake-tea-light" strokeWidth="1" strokeLinecap="round">
            <path d="M118 46.5 L114 51 M106 47.5 L101 49 M97 36 L93 35 M95 23 L90 20" />
            <path d="M121 47 L117 53 M103 42 L99 43 M93 28 L89 26" opacity="0.7" />
          </g>
          <path d="M126 108 l6 -4 l5 3 l-3 5 Z M138 111 l4 -2 l2 3 l-4 1 Z" fill={teaFill} className="stroke-cake-tea" strokeWidth="0.6" />
        </g>
      );
    case "chunks":
      return (
        <g>
          <FoldedWrapper />
          <Chunk d="M40 96 L52 84 L66 88 L62 102 L46 104 Z" fill={teaFill} />
          <Chunk d="M88 86 L104 82 L110 94 L98 104 L86 98 Z" fill={teaFill} />
          <Chunk d="M66 102 L74 94 L84 98 L80 108 L70 108 Z" fill={teaFill} />
          <g className="fill-cake-tea">
            <circle cx="114" cy="104" r="1.6" />
            <circle cx="120" cy="108" r="1.2" />
            <circle cx="56" cy="108" r="1.3" />
            <circle cx="36" cy="106" r="1" />
          </g>
        </g>
      );
    case "empty":
      return <FoldedWrapper />;
  }
}

// 운남 보이차 병차 (운하 brief, 2026-12-15): a round pressed cake standing on a small
// wooden stand, its stage following what is left of the open cake — wrapped (100),
// paper peeled (75), a wedge pried out (50), chunks on the wrapper (25), only the
// folded wrapper (0). The paper label hangs from the stand below.
// 운남 보이차 병차 (운하 브리프, 2026-12-15): 작은 나무 받침에 세운 둥근 병차. 연 병차의
// 남은 양에 따라 모습이 바뀐다 — 포장(100), 종이 벗김(75), 쐐기 떼어 냄(50), 포장지 위
// 조각(25), 접힌 포장지만(0). 종이 라벨은 받침 아래에 매달린다.
export function PuerhCake({ remainingPct, children }: { remainingPct: PantryRemainingPct; children?: ReactNode }) {
  const stage = cakeStage(remainingPct);
  const id = useId().replace(/:/g, "");
  const tea = `cake-tea-${id}`;
  const cake = `cake-clip-${id}`;
  const glow = `cake-glow-${id}`;
  return (
    <div data-vessel="cake" data-cake-stage={stage} className="relative flex w-[88%] flex-col items-center">
      <svg
        role="img"
        aria-label={`${STAGE_LABEL[stage]}, 연 병차 ${remainingPct}% 남음`}
        viewBox="0 0 160 124"
        className="relative block w-[min(100%,8rem)] overflow-visible"
      >
        <defs>
          <pattern id={tea} width="9" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)">
            <rect width="9" height="7" className="fill-cake-tea" />
            <path d="M1 2 q2 -1.5 4 0 M5 5.5 q2 -1.2 3.5 0.3" className="stroke-cake-tea-light" strokeWidth="0.9" fill="none" />
          </pattern>
          <clipPath id={cake}>
            <circle cx="80" cy="60" r="54" />
          </clipPath>
          <radialGradient id={glow} cx="0.32" cy="0.28" r="0.75">
            <stop offset="0" stopColor="white" stopOpacity="0.38" />
            <stop offset="0.6" stopColor="white" stopOpacity="0" />
            <stop offset="1" stopColor="black" stopOpacity="0.18" />
          </radialGradient>
        </defs>
        {/* Soft shadow where the cake meets the stand.
            병차가 받침에 닿는 곳의 옅은 그림자. */}
        <ellipse cx="80" cy="115" rx="50" ry="3.5" className="fill-black/20" />
        <StageArt stage={stage} tea={tea} cake={cake} />
        {(stage === "wrapped" || stage === "peeled" || stage === "cut") && (
          <circle cx="80" cy="60" r="54" fill={`url(#${glow})`} pointerEvents="none" />
        )}
        {/* The stand's ledge with two small pegs holding the cake upright.
            병차를 세워 받치는 작은 못 두 개와 받침 턱. */}
        <rect x="44" y="110" width="7" height="6" rx="1.5" className="fill-oak-deep" />
        <rect x="109" y="110" width="7" height="6" rx="1.5" className="fill-oak-deep" />
        <rect x="10" y="114" width="140" height="8" rx="2" className="fill-oak stroke-oak-deep" strokeWidth="1" />
        <path d="M12 116 H148" className="stroke-white/50" strokeWidth="1" />
      </svg>
      {/* The stand's legs behind the label, and two strings the label hangs on.
          라벨 뒤의 받침 다리와 라벨을 매단 끈 두 가닥. */}
      <div className="relative flex min-h-8 w-full justify-center">
        {/* Same width as the drawing, so the legs and strings sit under the ledge.
            그림과 같은 너비라 다리와 끈이 받침 턱 바로 아래에 온다. */}
        <span aria-hidden className="absolute inset-y-0 left-1/2 w-[min(100%,8rem)] -translate-x-1/2">
          <span className="absolute top-0 bottom-0 left-[16%] w-1.5 -skew-x-6 rounded-b-sm bg-oak-deep" />
          <span className="absolute top-0 right-[16%] bottom-0 w-1.5 skew-x-6 rounded-b-sm bg-oak-deep" />
          {children && (
            <>
              <span className="absolute top-0 left-[30%] h-2 w-px bg-mocha/60" />
              <span className="absolute top-0 right-[30%] h-2 w-px bg-mocha/60" />
            </>
          )}
        </span>
        {/* The label hangs a little above the plank so its last line stays clear.
            라벨은 판자보다 조금 위에 매달려 마지막 줄이 가려지지 않는다. */}
        {children && <div className="relative mt-2 mb-2.5 w-[84%]">{children}</div>}
      </div>
    </div>
  );
}
