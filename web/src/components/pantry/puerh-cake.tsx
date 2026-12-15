"use client";

import { useId, type ReactNode } from "react";

import { cakeStage, type CakeStage } from "@/lib/pantry-skins";
import type { PantryRemainingPct } from "@/types/pantry";

const STAGE_LABEL: Record<CakeStage, string> = {
  wrapped: "포장된 병차",
  peeled: "포장을 벗긴 병차",
  cut: "한쪽을 떼어 낸 병차",
  chunks: "조각만 남은 병차",
  empty: "빈 받침과 접힌 포장지",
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

// A tiny seeded random, so the leaf fibres are the same on the server and in every
// browser, on every visit.
// 작은 시드 난수. 잎 결이 서버와 모든 브라우저, 매번 똑같다.
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

// Pressed leaf: short curved fibres that mostly run around the centre, as the stone
// press swirls them, in deep and light umber with a few golden tips (운하 brief,
// 2026-12-16; was a tiled pattern that read as a waffle).
// 눌린 찻잎: 돌 누름에 휘감기듯 대체로 가운데를 도는 짧은 굽은 결. 짙은·옅은 암갈색에
// 금빛 싹 몇 개 (운하 브리프, 2026-12-16. 예전엔 와플처럼 보이던 반복 무늬).
const FIBRES = (() => {
  const rand = seeded(7);
  return Array.from({ length: 110 }, (_, i) => {
    const radius = 4 + Math.sqrt(rand()) * 50;
    const theta = rand() * Math.PI * 2;
    const x = 80 + Math.cos(theta) * radius;
    const y = 60 + Math.sin(theta) * radius;
    const dir = theta + Math.PI / 2 + (rand() - 0.5) * 1.1;
    const half = (3 + rand() * 5) / 2;
    const bend = (rand() - 0.5) * 3.5;
    const dx = Math.cos(dir) * half;
    const dy = Math.sin(dir) * half;
    const cx = x - Math.sin(dir) * bend;
    const cy = y + Math.cos(dir) * bend;
    return {
      d: `M${round(x - dx)} ${round(y - dy)} Q${round(cx)} ${round(cy)} ${round(x + dx)} ${round(y + dy)}`,
      tone: i % 13 === 0 ? "tip" : i % 2 ? "light" : "deep",
      width: round(0.6 + rand() * 0.7),
    } as const;
  });
})();

const FIBRE_CLASS = {
  deep: "stroke-cake-tea-deep",
  light: "stroke-cake-tea-light",
  tip: "stroke-cake-tea-tip opacity-70",
} as const;

// The leaf face inside a clip: dark base, faint press rings, then the fibres.
// 자르기 안의 찻잎 면: 짙은 바탕, 옅은 누름 고리, 그 위에 결.
function LeafFace({ clip }: { clip: string }) {
  return (
    <g clipPath={`url(#${clip})`} data-cake-leaf="">
      <rect x="0" y="0" width="160" height="124" className="fill-cake-tea" />
      <g fill="none" className="stroke-cake-tea-deep" strokeWidth="1.2" opacity="0.45">
        <circle cx="80" cy="60" r="22" />
        <circle cx="80" cy="60" r="40" />
      </g>
      <g fill="none" strokeLinecap="round">
        {FIBRES.map((fibre) => (
          <path key={fibre.d} d={fibre.d} className={FIBRE_CLASS[fibre.tone]} strokeWidth={fibre.width} />
        ))}
      </g>
    </g>
  );
}

// The cake at 50%: the round with a jagged wedge pried out of the upper right edge.
// 50%의 병차: 오른쪽 위 가장자리에서 들쭉날쭉한 쐐기를 떼어 낸 원.
const CUT_D =
  "M89.4 6.8 A54 54 0 1 0 130.7 41.5 L124 42.5 L121 46 L116 49.5 L112 45 L108 46.5 L103 47 L101 41 L98 38 L95 33 L97 28 L96 24 L92 18 L93 14 L94 11 Z";
// Just the broken edge, to draw the fracture on.
// 깨진 가장자리만. 그 위에 갈라진 결을 그린다.
const BREAK_D =
  "M130.7 41.5 L124 42.5 L121 46 L116 49.5 L112 45 L108 46.5 L103 47 L101 41 L98 38 L95 33 L97 28 L96 24 L92 18 L93 14 L94 11 L89.4 6.8";

// The cotton wrapper folded flat on the ledge: low, opaque paper with crease lines,
// fibre flecks and the seal on its front flap (운하 brief, 2026-12-16; was a tall tent
// that read as a plastic cover).
// 받침 턱 위에 납작하게 접힌 면지: 낮고 불투명한 종이에 접힌 선, 섬유 점, 앞 날개의
// 인장 (운하 브리프, 2026-12-16. 예전엔 비닐 덮개처럼 보이던 높은 천막).
function FlatWrapper({ wide }: { wide: boolean }) {
  const [l, r] = wide ? [20, 140] : [46, 114];
  return (
    <g data-cake-wrapper="">
      <path
        d={`M${l} 114 L${l + 9} 104 L${r - 9} 104 L${r} 114 Z`}
        className="fill-cake-paper stroke-cake-paper-shade"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d={`M${l + 9} 104 L${l + 16} 114 M${r - 9} 104 L${r - 16} 114 M${(l + r) / 2 - 14} 104 L${(l + r) / 2 - 12} 114`}
        className="stroke-cake-paper-shade"
        strokeWidth="0.8"
      />
      <g className="fill-cake-paper-shade" opacity="0.8">
        <circle cx={l + 24} cy="108" r="0.6" />
        <circle cx={l + 40} cy="111" r="0.5" />
        <circle cx={r - 30} cy="107" r="0.6" />
        <circle cx={r - 18} cy="111" r="0.5" />
      </g>
      <Seal x={(l + r) / 2 - 4} y={106} size={7} />
    </g>
  );
}

// Angular chunks resting on the wrapper; their union is one clip for the leaf face.
// 포장지 위에 놓인 모난 조각들. 합친 모양이 찻잎 면의 자르기 하나가 된다.
const CHUNKS = [
  "M34 104 L39 92 L50 87 L58 95 L55 104 Z",
  "M62 104 L66 91 L79 86 L88 95 L85 104 Z",
  "M93 104 L97 95 L108 92 L115 99 L112 104 Z",
  "M56 104 L59 98 L65 99 L64 104 Z",
];

function StageArt({ stage, ids }: { stage: CakeStage; ids: { cake: string; cut: string; chunks: string } }) {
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
          <LeafFace clip={ids.cake} />
          <circle cx="80" cy="60" r="54" fill="none" className="stroke-cake-tea-deep" strokeWidth="1.2" />
          {/* Paper still on the left; the right side peeled back in a curl.
              왼쪽은 아직 종이, 오른쪽은 말려 벗겨졌다. */}
          <g clipPath={`url(#${ids.cake})`}>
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
          {/* Peeled 한지 tucked behind the lower left of the cake.
              병차 왼쪽 아래 뒤로 접혀 들어간 벗긴 한지. */}
          <path
            d="M8 112 L14 74 Q20 64 30 70 L46 112 Z"
            className="fill-cake-paper stroke-cake-paper-shade"
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          <path d="M14 74 L24 112 M20 68 L34 112" className="stroke-cake-paper-shade" strokeWidth="0.7" />
          {/* The wedge is truly gone: only the cake shape is painted, so the shelf shows
              through the gap (운하 brief, 2026-12-16).
              쐐기는 정말 비어 있다: 병차 모양만 칠해 틈으로 선반이 보인다 (운하 브리프,
              2026-12-16). */}
          <g data-cake-break="">
            <LeafFace clip={ids.cut} />
            <path d={CUT_D} fill="none" className="stroke-cake-tea-deep" strokeWidth="1.2" strokeLinejoin="round" />
            {/* A rough fractured edge: a dark break line with lighter layers lifting off it.
                거친 깨진 가장자리: 짙은 갈라짐 선과 그 위로 들뜬 옅은 결. */}
            <path d={BREAK_D} fill="none" className="stroke-cake-tea-deep" strokeWidth="2.4" strokeLinejoin="round" />
            <path
              d={BREAK_D}
              fill="none"
              className="stroke-cake-tea-tip"
              strokeWidth="0.8"
              strokeDasharray="3 2.5"
              transform="translate(-1.6 1.4)"
            />
            <g className="fill-cake-tea-light stroke-cake-tea-deep" strokeWidth="0.5">
              <path d="M111 47.5 l3 -3 l3 1.5 l-2 2.5 Z" />
              <path d="M99 36 l2.5 -2.5 l2 2 l-2.5 1.5 Z" />
              <path d="M93 21 l2.5 -1.5 l1 2.5 l-2.5 1 Z" />
            </g>
          </g>
          {/* Two flakes fallen on the ledge.
              받침 턱에 떨어진 부스러기 둘. */}
          <g className="fill-cake-tea stroke-cake-tea-deep" strokeWidth="0.5">
            <path d="M124 110 l5 -4 l5 2 l-2 4 Z" />
            <path d="M137 111.5 l3 -2.5 l3 1.5 l-2 2 Z" />
          </g>
        </g>
      );
    case "chunks":
      return (
        <g>
          <FlatWrapper wide />
          <LeafFace clip={ids.chunks} />
          <g fill="none" className="stroke-cake-tea-deep" strokeWidth="1" strokeLinejoin="round">
            {CHUNKS.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          {/* A lighter top edge on each chunk, where the layers split.
              조각마다 결이 갈라진 윗면의 옅은 가장자리. */}
          <g fill="none" className="stroke-cake-tea-tip" strokeWidth="0.8" strokeLinecap="round" opacity="0.8">
            <path d="M39 92 L50 87 L58 95" />
            <path d="M66 91 L79 86 L88 95" />
            <path d="M97 95 L108 92 L115 99" />
          </g>
          <g className="fill-cake-tea">
            <circle cx="120" cy="106" r="1.4" />
            <circle cx="125" cy="109" r="1" />
            <circle cx="30" cy="108" r="1.1" />
            <circle cx="90" cy="108" r="0.9" />
          </g>
        </g>
      );
    case "empty":
      return <FlatWrapper wide={false} />;
  }
}

// 운남 보이차 병차 (운하 brief, 2026-12-15): a round pressed cake standing on a small
// wooden stand, its stage following what is left of the open cake — wrapped (100),
// paper peeled (75), a wedge pried out (50), chunks on the flat wrapper (25), the bare
// stand with a small folded wrapper (0). The paper label hangs from the stand below.
// Polished 2026-12-16: leaf fibres, a truly empty gap, a flat opaque wrapper.
// 운남 보이차 병차 (운하 브리프, 2026-12-15): 작은 나무 받침에 세운 둥근 병차. 연 병차의
// 남은 양에 따라 모습이 바뀐다 — 포장(100), 종이 벗김(75), 쐐기 떼어 냄(50), 포장지 위
// 조각(25), 빈 받침과 작게 접힌 포장지(0). 종이 라벨은 받침 아래에 매달린다.
// 2026-12-16 다듬기: 잎 결, 정말 빈 틈, 납작하고 불투명한 포장지.
export function PuerhCake({ remainingPct, children }: { remainingPct: PantryRemainingPct; children?: ReactNode }) {
  const stage = cakeStage(remainingPct);
  const id = useId().replace(/:/g, "");
  const ids = { cake: `cake-clip-${id}`, cut: `cake-cut-${id}`, chunks: `cake-chunks-${id}` };
  const glow = `cake-glow-${id}`;
  const standing = stage === "wrapped" || stage === "peeled" || stage === "cut";
  return (
    <div data-vessel="cake" data-cake-stage={stage} className="relative flex w-[88%] flex-col items-center">
      <svg
        role="img"
        aria-label={`${STAGE_LABEL[stage]}, 연 병차 ${remainingPct}% 남음`}
        viewBox="0 0 160 124"
        className="relative block w-[min(100%,8rem)] overflow-visible"
      >
        <defs>
          <clipPath id={ids.cake}>
            <circle cx="80" cy="60" r="54" />
          </clipPath>
          <clipPath id={ids.cut}>
            <path d={CUT_D} />
          </clipPath>
          <clipPath id={ids.chunks}>
            {CHUNKS.map((d) => (
              <path key={d} d={d} />
            ))}
          </clipPath>
          <radialGradient id={glow} cx="0.32" cy="0.28" r="0.75">
            <stop offset="0" stopColor="white" stopOpacity="0.38" />
            <stop offset="0.6" stopColor="white" stopOpacity="0" />
            <stop offset="1" stopColor="black" stopOpacity="0.18" />
          </radialGradient>
        </defs>
        {/* Soft shadow where the cake meets the stand.
            병차가 받침에 닿는 곳의 옅은 그림자. */}
        {standing && <ellipse cx="80" cy="115" rx="50" ry="3.5" className="fill-black/20" />}
        <StageArt stage={stage} ids={ids} />
        {/* The sheen follows the cake's own outline, so the pried-out gap stays empty.
            광은 병차 윤곽만 따라가 떼어 낸 틈은 비어 있다. */}
        {standing && (
          <path
            d={stage === "cut" ? CUT_D : "M80 6 A54 54 0 1 0 80.01 6 Z"}
            fill={`url(#${glow})`}
            pointerEvents="none"
          />
        )}
        {/* The stand's ledge with two small pegs holding the cake upright.
            병차를 세워 받치는 작은 못 두 개와 받침 턱. */}
        {standing && (
          <>
            <rect x="44" y="110" width="7" height="6" rx="1.5" className="fill-oak-deep" />
            <rect x="109" y="110" width="7" height="6" rx="1.5" className="fill-oak-deep" />
          </>
        )}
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
