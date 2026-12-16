"use client";

import type { ReactNode } from "react";

import { KIND_LABELS, isLow } from "@/lib/pantry-view";
import { cn } from "@/lib/utils";
import { resolveItemSkin } from "@/lib/pantry-skins";
import type { PantryItemOut, PantryRemainingPct, PantrySkin } from "@/types/pantry";
import { ItemMenu } from "./pantry-bits";
import { PuerhCake } from "./puerh-cake";

// The vessels on the standing 찻장 (운하 2026-12-15): each kind has its own shape —
// a metal tea tin, a kraft coffee pouch, a cork-stoppered glass jar — instead of one
// white card. All text sits on a paper label so it keeps full contrast on metal,
// kraft and glass.
// 서 있는 찻장의 용기 (운하 2026-12-15): 흰 카드 하나 대신 종류마다 제 모양 — 차는
// 금속 깡통, 커피는 크라프트 봉투, 기타는 코르크 마개 유리병. 글자는 모두 종이 라벨
// 위에 있어 금속·크라프트·유리 위에서도 대비가 그대로다.

// "약 875g": the open pack is only known in 25% steps, so the grams are a guess.
// "약 875g": 연 봉지는 25% 단위로만 알아서 그램은 짐작이다.
export function gramsLabel(grams: number | null): string | null {
  if (grams === null) return null;
  return grams >= 1000 ? `약 ${(grams / 1000).toFixed(1).replace(/\.0$/, "")}kg` : `약 ${grams}g`;
}

// Kept here too: the shelf tests and older imports read it from this file.
// 여기서도 내보낸다: 선반 테스트와 예전 import가 이 파일에서 읽는다.
export { tinColour } from "@/lib/pantry-skins";

type VesselProps = {
  item: PantryItemOut;
  canEdit: boolean;
  onQuick: () => void;
  onEdit: () => void;
  onFinish: () => void;
  onDelete: () => void;
};

export function Vessel(props: VesselProps) {
  const { item, canEdit, onQuick } = props;
  const label = <PaperLabel {...props} />;
  const skin = resolveItemSkin(item);
  return (
    <article
      data-tin={item.kind}
      data-skin={skin}
      aria-label={item.name}
      className="group relative flex h-full flex-col items-center justify-end"
    >
      {/* The whole vessel is the quick-edit button; the ⋯ menu on the label sits above it.
          용기 전체가 빠른 수정 버튼이고, 라벨의 ⋯ 메뉴는 그 위에 있다. */}
      {canEdit && (
        <button
          type="button"
          aria-label={`${item.name} 빠르게 수정`}
          onClick={onQuick}
          className="absolute inset-0 z-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
      )}
      {/* A soft elliptical contact shadow on the plank.
          판자 위의 옅은 타원 접지 그림자. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-1 left-1/2 h-3 w-[76%] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgba(52,34,18,0.38),transparent)]"
      />
      <div
        className={cn(
          "pointer-events-none relative flex w-full origin-bottom flex-col items-center motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out",
          // A playful lift for editors (the tin is a button); never with reduced motion.
          // 편집할 수 있으면 살짝 들린다 (용기가 버튼). 동작 줄이기 설정에서는 없다.
          canEdit &&
            "motion-safe:group-focus-within:-translate-y-1.5 motion-safe:group-focus-within:-rotate-1 motion-safe:group-hover:-translate-y-1.5 motion-safe:group-hover:-rotate-1",
        )}
      >
        <ContainerArtwork skin={skin} remainingPct={item.remaining_pct}>
          {label}
        </ContainerArtwork>
      </div>
    </article>
  );
}

// The open pack, rising from the bottom: a slim level window on tins and pouches, the
// jar's own glass on jars. Amber at 25% or less.
// 연 봉지가 아래부터 차오른다: 깡통·봉투는 가는 수위 창, 병은 유리 자체. 25% 이하는 호박색.
function Fill({ pct, className, tint }: { pct: PantryRemainingPct; className: string; tint: string }) {
  const amber = pct <= 25;
  return (
    <span
      role="img"
      aria-label={`연 봉지 ${pct}% 남음`}
      data-tin-fill=""
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 motion-safe:transition-[height] motion-safe:duration-500",
        pct > 0 && "border-t",
        amber ? "border-amber-edge/60 bg-amber-dot/45" : tint,
        className,
      )}
      style={{ height: `${pct}%` }}
    />
  );
}

function LevelWindow({
  pct,
  tint,
  track = "bg-black/25",
}: {
  pct: PantryRemainingPct;
  tint: string;
  track?: string;
}) {
  return (
    <span
      className={cn(
        "absolute top-7 right-[7%] bottom-7 w-1.5 overflow-hidden rounded-full shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]",
        track,
      )}
    >
      <Fill pct={pct} className="rounded-full" tint={tint} />
    </span>
  );
}

type ArtProps = { remainingPct: PantryRemainingPct; children?: ReactNode };

// One container skin, drawn around whatever sits on it (the shelf passes the paper
// label; the picker passes nothing). The label is the same on every skin, so name,
// ⋯ menu and readout keep their contrast and clicks (운하 brief, 2026-12-15).
// 용기 스킨 하나. 위에 놓이는 것(선반은 종이 라벨, 고르기는 없음)을 감싸 그린다.
// 라벨은 모든 스킨에서 같아서 이름·⋯ 메뉴·잔량의 대비와 누르기가 그대로다
// (운하 브리프, 2026-12-15).
export function ContainerArtwork({ skin, ...props }: ArtProps & { skin: PantrySkin }) {
  switch (skin) {
    case "dahongpao_red":
      return <TeaTin {...props} tone="crimson" />;
    case "longjing_jade":
      return <TeaTin {...props} tone="jade" />;
    case "silver_needle_white":
      return <PorcelainTin {...props} />;
    case "black_pouch":
      return <CoffeePouch {...props} tone="black" />;
    case "cork_jar":
      return <GlassJar {...props} />;
    case "puerh_cake":
      return <PuerhCake {...props} />;
    case "kraft_pouch":
      return <CoffeePouch {...props} tone="kraft" />;
  }
}

const TIN_TONES = {
  crimson: { body: "bg-tin-crimson", trim: "bg-tin-gold/75", lid: "border-tin-gold/70" },
  jade: { body: "bg-tin-green", trim: "bg-tin-brass/80", lid: "border-tin-brass/80" },
} as const;

// 차 — a Chinese tea tin: brushed metal, fine trim bands, a stepped domed lid. The
// jade tin also carries a faint etched mountain-and-bamboo line under the label.
// 차 — 중국 차 깡통: 결 있는 금속, 가는 테 두 줄, 계단식 둥근 뚜껑. 비취 깡통에는
// 라벨 아래로 옅게 새긴 산·대나무 선이 있다.
function TeaTin({ remainingPct, children, tone }: ArtProps & { tone: keyof typeof TIN_TONES }) {
  const t = TIN_TONES[tone];
  return (
    <div data-vessel="tin" className="relative w-[76%]">
      <span aria-hidden data-tin-lid="" className="relative block">
        <span className={cn("tin-metal absolute -top-2 left-1/2 h-2.5 w-[34%] -translate-x-1/2 rounded-t-full", t.body)} />
        <span
          className={cn(
            "tin-metal relative -mx-[4%] block h-[18px] rounded-t-[7px] border-b shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_2px_3px_rgba(0,0,0,0.3)]",
            t.body,
            t.lid,
          )}
        />
      </span>
      <div
        className={cn(
          "tin-metal tin-brushed relative flex h-[188px] flex-col justify-end pb-3.5 rounded-b-[6px] shadow-[inset_0_-2px_4px_rgba(0,0,0,0.25)]",
          t.body,
        )}
      >
        <span aria-hidden className={cn("absolute inset-x-0 top-2 h-px", t.trim)} />
        <span aria-hidden className={cn("absolute inset-x-0 top-3 h-px opacity-60", t.trim)} />
        <span aria-hidden className={cn("absolute inset-x-0 bottom-3 h-px opacity-60", t.trim)} />
        <span aria-hidden className={cn("absolute inset-x-0 bottom-2 h-px", t.trim)} />
        {tone === "jade" && <EtchedHills />}
        {/* Specular highlight bar on the left.
            왼쪽의 반사광 줄. */}
        <span aria-hidden className="absolute top-1 bottom-1 left-[11%] w-[7%] rounded-full bg-white/20 blur-[1px]" />
        <LevelWindow pct={remainingPct} tint="border-tin-gold/80 bg-tin-gold/70" />
        <div className="relative pr-[12%] pl-[6%]">{children}</div>
      </div>
    </div>
  );
}

// Faint etched hills, mist and two bamboo stems for the jade tin.
// 비취 깡통에 옅게 새긴 산, 안개, 대나무 두 줄기.
function EtchedHills() {
  return (
    <svg
      aria-hidden
      data-etching=""
      viewBox="0 0 100 160"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-4 bottom-4 h-[calc(100%-2rem)] w-full text-white/16"
      fill="none"
      stroke="currentColor"
      strokeWidth="0.8"
      strokeLinecap="round"
    >
      <path d="M0 132 C14 118 22 112 32 122 S52 104 64 116 S84 100 100 112" />
      <path d="M0 144 C18 134 30 138 44 130 S70 128 82 134 S94 132 100 136" opacity="0.7" />
      <path d="M8 104 H34 M58 96 H92" strokeDasharray="2 3" opacity="0.6" />
      <path d="M86 160 V18 M86 60 l-8 -6 M86 92 l7 -7 M80 160 V44 M80 70 l-6 -5" />
      <path d="M86 40 h-2 M86 76 h-2 M80 104 h-2 M86 120 h-2" strokeWidth="1.4" />
    </svg>
  );
}

// 백호은침 — a matte porcelain tin: soft glaze sheen, a brushed silver lid rim and one
// thin painted line.
// 백호은침 — 무광 백자 깡통: 은은한 유약 광, 결 있는 은색 뚜껑 테, 가는 그림 선 하나.
function PorcelainTin({ remainingPct, children }: ArtProps) {
  return (
    <div data-vessel="tin" className="relative w-[74%]">
      <span aria-hidden data-tin-lid="" className="relative block">
        <span className="absolute -top-2 left-1/2 h-2.5 w-[30%] -translate-x-1/2 rounded-t-full bg-porcelain shadow-[inset_0_1px_0_white,inset_0_-1px_1px_rgba(0,0,0,0.12)]" />
        <span className="tin-metal relative -mx-[3%] block h-[16px] rounded-t-[8px] border-b border-black/15 bg-tin-silver shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_2px_3px_rgba(0,0,0,0.22)]" />
      </span>
      <div className="porcelain-glaze relative flex h-[190px] flex-col justify-end pb-4.5 rounded-b-[14px] shadow-[inset_0_-3px_6px_rgba(90,80,60,0.18),inset_0_0_0_1px_rgba(120,110,90,0.16)]">
        <span aria-hidden className="absolute inset-x-[6%] top-3 h-px bg-porcelain-line/55" />
        <span aria-hidden className="absolute inset-x-[6%] bottom-4 h-px bg-porcelain-line/55" />
        <span aria-hidden className="absolute top-2 bottom-3 left-[12%] w-[9%] rounded-full bg-white/55 blur-[2px]" />
        <LevelWindow pct={remainingPct} tint="border-tin-silver bg-tin-silver/90" track="bg-black/15" />
        <div className="relative pr-[12%] pl-[6%]">{children}</div>
      </div>
    </div>
  );
}

const POUCH_TONES = {
  kraft: {
    body: "bg-kraft bg-[linear-gradient(90deg,rgba(80,52,28,0.3),rgba(255,240,220,0.12)_22%,transparent_50%,rgba(80,52,28,0.12)_78%,rgba(80,52,28,0.32)),linear-gradient(180deg,transparent_80%,rgba(80,52,28,0.22))]",
    seal: "bg-kraft border-roast/45 bg-[repeating-linear-gradient(90deg,rgba(80,52,28,0.22)_0_1px,transparent_1px_4px)]",
    valve: "bg-roast/50 ring-roast/40",
    track: "bg-black/25",
  },
  black: {
    body: "bg-pouch-black bg-[linear-gradient(90deg,rgba(0,0,0,0.45),rgba(255,255,255,0.07)_22%,transparent_50%,rgba(0,0,0,0.12)_78%,rgba(0,0,0,0.5)),linear-gradient(180deg,transparent_80%,rgba(0,0,0,0.3))]",
    seal: "bg-pouch-black border-black/50 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.12)_0_1px,transparent_1px_4px)]",
    valve: "bg-black/60 ring-white/25",
    track: "bg-white/15",
  },
} as const;

// 커피 — a standing bean pouch: crimped heat seal, tapered sides with gusset shadows,
// and the one-way degassing valve.
// 커피 — 서 있는 원두 봉투: 주름진 밀봉 띠, 옆 주름 그림자가 진 좁아지는 옆면, 가스 배출 밸브.
function CoffeePouch({ remainingPct, children, tone }: ArtProps & { tone: keyof typeof POUCH_TONES }) {
  const t = POUCH_TONES[tone];
  return (
    <div data-vessel="pouch" className="relative w-[84%]">
      <span
        aria-hidden
        data-tin-lid=""
        className={cn("relative mx-[3%] block h-5 rounded-t-[3px] border-b-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]", t.seal)}
      />
      <div className="relative h-[186px] [clip-path:polygon(3%_0,97%_0,100%_100%,0_100%)]">
        <div className={cn("absolute inset-0", t.body)} />
        <span aria-hidden data-valve="" className={cn("absolute top-3 left-1/2 size-2.5 -translate-x-1/2 rounded-full ring-2", t.valve)} />
        <LevelWindow pct={remainingPct} tint="border-roast/70 bg-roast/80" track={t.track} />
        <div className="relative flex h-full flex-col justify-end pr-[13%] pb-3.5 pl-[7%]">{children}</div>
      </div>
    </div>
  );
}

// 기타 — a glass jar with a cork stopper; what is left fills the glass from the bottom.
// 기타 — 코르크 마개 유리병. 남은 양이 유리 아래부터 찬다.
// The glass is the jar-glass token: white by day, a dimmer warm glass in dark mode so
// the jar does not glow on the evening shelf (운하 brief, 2026-12-16).
// 유리는 jar-glass 토큰: 낮에는 흰색, 다크 모드에서는 저녁 선반에서 빛나지 않게 낮춘
// 따뜻한 유리 (운하 브리프, 2026-12-16).
function GlassJar({ remainingPct, children }: ArtProps) {
  return (
    <div data-vessel="jar" className="relative w-[70%]">
      <span
        aria-hidden
        data-tin-lid=""
        className="relative mx-auto block h-5 w-[50%] rounded-t-[6px] rounded-b-[3px] bg-cork bg-[radial-gradient(circle_at_30%_40%,rgba(90,60,30,0.35)_0_1px,transparent_1.5px),radial-gradient(circle_at_70%_65%,rgba(90,60,30,0.3)_0_1px,transparent_1.5px)] bg-size-[7px_7px,9px_9px] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_2px_2px_rgba(0,0,0,0.2)]"
      />
      <span aria-hidden className="mx-auto block h-2 w-[60%] border-x border-jar-glass/70 bg-jar-glass/35" />
      <div className="relative flex h-[176px] flex-col justify-end pb-3.5 overflow-hidden rounded-[22px] rounded-t-[14px] border border-jar-glass/70 bg-jar-glass/45 shadow-[inset_0_0_12px_color-mix(in_oklab,var(--color-jar-glass)_60%,transparent),0_1px_2px_rgba(0,0,0,0.12)] backdrop-blur-[2px]">
        <Fill pct={remainingPct} className="" tint="border-sand/80 bg-jar-fill/45" />
        {/* The glass reflection streak down the left edge.
            왼쪽 가장자리의 유리 반사 줄. */}
        <span aria-hidden className="absolute top-3 bottom-5 left-[9%] w-[6%] rounded-full bg-jar-glass/75" />
        <div className="relative px-[7%]">{children}</div>
      </div>
    </div>
  );
}

// The paper label: name (the hero), • 부족, the memo line, and the readout.
// 종이 라벨: 이름(주인공), • 부족, 메모 한 줄, 잔량 표시.
// In dark mode the paper turns a warm dark card with ivory text and a faint warm edge,
// not a white sticker on a dark shelf (운하 brief, 2026-12-16).
// 다크 모드에서 종이는 상아색 글자와 옅은 따뜻한 테두리의 어두운 카드가 된다. 어두운
// 선반 위의 흰 스티커가 아니다 (운하 브리프, 2026-12-16).
function PaperLabel({ item, canEdit, onEdit, onFinish, onDelete }: VesselProps) {
  const low = isLow(item);
  const amber = item.remaining_pct <= 25;
  const grams = gramsLabel(item.estimated_g);
  return (
    <div
      data-tin-label=""
      className={cn(
        "@container relative rounded-[3px] bg-label-paper px-2 pt-1 pb-1.5 text-left shadow-[0_1px_2px_rgba(44,29,21,0.3),inset_0_0_0_1px_var(--color-label-edge)]",
        // With reduced motion the lift is off, so the label rings on hover instead.
        // 동작 줄이기에서는 들림이 없어서 대신 라벨에 테두리가 생긴다.
        canEdit && "motion-reduce:group-hover:ring-2 motion-reduce:group-hover:ring-oak-deep",
      )}
    >
      <span className="sr-only">{KIND_LABELS[item.kind]}</span>
      <div className="flex items-start gap-0.5">
        <p className="line-clamp-2 min-w-0 flex-1 font-heading text-[13px] leading-tight font-semibold tracking-tight wrap-break-word break-keep text-ink @[6rem]:text-[14px] @[7rem]:text-[16px] @[8rem]:text-[17px]">
          {item.name}
        </p>
        {canEdit && (
          <ItemMenu
            name={item.name}
            onEdit={onEdit}
            onFinish={onFinish}
            onDelete={onDelete}
            className="pointer-events-auto relative z-10 -mt-0.5 -mr-1.5 shrink-0"
          />
        )}
      </div>
      {/* The memo stays for screen readers and in 목록 view; on the shelf it would add a
          line and push the label over the art (운하 brief, 2026-12-16).
          메모는 화면 읽기와 목록 보기에 남는다. 선반에서는 줄이 늘어 라벨이 그림을 덮는다
          (운하 브리프, 2026-12-16). */}
      {item.note && <span className="sr-only">메모: {item.note}</span>}
      {/* One readout line for every label, 부족 inline after the %, so a low label is never
          taller than the others. The grams join only when the label is wide enough
          (운하 brief, 2026-12-16; they stay in 목록 view and the edit sheet).
          라벨마다 잔량 한 줄, 부족은 % 바로 뒤에 붙어 부족한 라벨도 더 커지지 않는다.
          그램은 라벨이 넉넉할 때만 붙는다 (운하 브리프, 2026-12-16. 목록 보기와 수정
          창에는 늘 있다). */}
      <p
        data-readout=""
        className="mt-0.5 flex items-center gap-x-1 overflow-hidden text-caption whitespace-nowrap tabular-nums"
      >
        <span className={cn("font-semibold", amber ? "text-amber-ink" : "text-ink")}>{item.remaining_pct}%</span>
        {low && (
          <span data-low="" title="부족" className="inline-flex items-center gap-0.5 text-micro font-semibold text-amber-ink">
            <span aria-hidden className="size-1.5 rounded-full bg-amber-dot" />
            {/* A narrow label keeps the amber dot and reads the word out loud.
                좁은 라벨은 호박색 점만 두고 낱말은 읽어 준다. */}
            <span className="sr-only @[6.5rem]:not-sr-only">부족</span>
          </span>
        )}
        {/* In a narrow low label the amber dot already parts % from the count.
            좁은 부족 라벨에서는 호박색 점이 이미 %와 개수를 나눈다. */}
        <span aria-hidden className={cn("text-taupe", low && "hidden @[6.5rem]:inline")}>
          ·
        </span>
        <span className="truncate text-mocha">
          {grams && (
            <span data-readout-grams="" className={cn("hidden", low ? "@[8.5rem]:inline" : "@[7rem]:inline")}>
              {grams} ·{" "}
            </span>
          )}
          {item.quantity}개
        </span>
      </p>
    </div>
  );
}
