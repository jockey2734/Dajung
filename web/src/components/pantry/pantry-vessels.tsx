"use client";

import type { ReactNode } from "react";

import { KIND_LABELS, isLow } from "@/lib/pantry-view";
import { cn } from "@/lib/utils";
import type { PantryItemOut } from "@/types/pantry";
import { ItemMenu } from "./pantry-bits";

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

// Tea tins alternate green and crimson by name, the same tin every visit; red teas
// (홍차, 대홍포 …) are always crimson.
// 차 깡통은 이름으로 초록·진홍을 번갈아, 올 때마다 같은 색. 붉은 차(홍차, 대홍포 …)는
// 늘 진홍.
export function tinColour(name: string): "green" | "crimson" {
  if (name.includes("홍")) return "crimson";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash) % 2 === 0 ? "green" : "crimson";
}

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
  return (
    <article
      data-tin={item.kind}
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
        {item.kind === "tea" ? (
          <TeaTin item={item}>{label}</TeaTin>
        ) : item.kind === "coffee" ? (
          <CoffeePouch item={item}>{label}</CoffeePouch>
        ) : (
          <GlassJar item={item}>{label}</GlassJar>
        )}
      </div>
    </article>
  );
}

// The open pack, rising from the bottom: a slim level window on tins and pouches, the
// jar's own glass on jars. Amber at 25% or less.
// 연 봉지가 아래부터 차오른다: 깡통·봉투는 가는 수위 창, 병은 유리 자체. 25% 이하는 호박색.
function Fill({ item, className, tint }: { item: PantryItemOut; className: string; tint: string }) {
  const amber = item.remaining_pct <= 25;
  return (
    <span
      role="img"
      aria-label={`연 봉지 ${item.remaining_pct}% 남음`}
      data-tin-fill=""
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 motion-safe:transition-[height] motion-safe:duration-500",
        item.remaining_pct > 0 && "border-t",
        amber ? "border-[#B45309]/60 bg-[#D97706]/45" : tint,
        className,
      )}
      style={{ height: `${item.remaining_pct}%` }}
    />
  );
}

function LevelWindow({ item, tint }: { item: PantryItemOut; tint: string }) {
  return (
    <span
      className="absolute top-7 right-[7%] bottom-7 w-1.5 overflow-hidden rounded-full bg-black/25 shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]"
    >
      <Fill item={item} className="rounded-full" tint={tint} />
    </span>
  );
}

// 차 — a Chinese tea tin: metallic sheen, gold trim, a stepped domed lid.
// 차 — 중국 차 깡통: 금속 광택, 금색 테, 계단식 둥근 뚜껑.
function TeaTin({ item, children }: { item: PantryItemOut; children: ReactNode }) {
  const colour = tinColour(item.name) === "crimson" ? "bg-tin-crimson" : "bg-tin-green";
  return (
    <div data-vessel="tin" className="relative w-[76%]">
      <span aria-hidden data-tin-lid="" className="relative block">
        <span className={cn("tin-metal absolute -top-2 left-1/2 h-2.5 w-[34%] -translate-x-1/2 rounded-t-full", colour)} />
        <span
          className={cn(
            "tin-metal relative -mx-[4%] block h-[18px] rounded-t-[7px] border-b border-tin-gold/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_2px_3px_rgba(0,0,0,0.3)]",
            colour,
          )}
        />
      </span>
      <div
        className={cn(
          "tin-metal relative flex h-[188px] flex-col justify-center rounded-b-[6px] shadow-[inset_0_-2px_4px_rgba(0,0,0,0.25)]",
          colour,
        )}
      >
        <span aria-hidden className="absolute inset-x-0 top-2 h-px bg-tin-gold/75" />
        <span aria-hidden className="absolute inset-x-0 bottom-2 h-px bg-tin-gold/75" />
        {/* Specular highlight bar on the left.
            왼쪽의 반사광 줄. */}
        <span aria-hidden className="absolute top-1 bottom-1 left-[11%] w-[7%] rounded-full bg-white/20 blur-[1px]" />
        <LevelWindow item={item} tint="border-tin-gold/80 bg-tin-gold/70" />
        <div className="relative px-[9%]">{children}</div>
      </div>
    </div>
  );
}

// 커피 — a standing kraft pouch: crimped heat-seal strip, slightly tapered sides.
// 커피 — 서 있는 크라프트 봉투: 주름진 밀봉 띠, 살짝 좁아지는 옆면.
function CoffeePouch({ item, children }: { item: PantryItemOut; children: ReactNode }) {
  return (
    <div data-vessel="pouch" className="relative w-[84%]">
      <span
        aria-hidden
        data-tin-lid=""
        className="relative mx-[3%] block h-5 rounded-t-[3px] border-b-2 border-roast/45 bg-kraft bg-[repeating-linear-gradient(90deg,rgba(80,52,28,0.22)_0_1px,transparent_1px_4px)] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
      />
      <div className="relative h-[186px] [clip-path:polygon(3%_0,97%_0,100%_100%,0_100%)]">
        <div className="absolute inset-0 bg-kraft bg-[linear-gradient(90deg,rgba(80,52,28,0.3),rgba(255,240,220,0.12)_22%,transparent_50%,rgba(80,52,28,0.12)_78%,rgba(80,52,28,0.32)),linear-gradient(180deg,transparent_80%,rgba(80,52,28,0.22))]" />
        <LevelWindow item={item} tint="border-roast/70 bg-roast/80" />
        <div className="relative flex h-full flex-col justify-center px-[10%]">{children}</div>
      </div>
    </div>
  );
}

// 기타 — a glass jar with a cork stopper; what is left fills the glass from the bottom.
// 기타 — 코르크 마개 유리병. 남은 양이 유리 아래부터 찬다.
function GlassJar({ item, children }: { item: PantryItemOut; children: ReactNode }) {
  return (
    <div data-vessel="jar" className="relative w-[70%]">
      <span
        aria-hidden
        data-tin-lid=""
        className="relative mx-auto block h-5 w-[50%] rounded-t-[6px] rounded-b-[3px] bg-cork bg-[radial-gradient(circle_at_30%_40%,rgba(90,60,30,0.35)_0_1px,transparent_1.5px),radial-gradient(circle_at_70%_65%,rgba(90,60,30,0.3)_0_1px,transparent_1.5px)] bg-size-[7px_7px,9px_9px] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_2px_2px_rgba(0,0,0,0.2)]"
      />
      <span aria-hidden className="mx-auto block h-2 w-[60%] border-x border-white/70 bg-white/35" />
      <div className="relative flex h-[176px] flex-col justify-center overflow-hidden rounded-[22px] rounded-t-[14px] border border-white/70 bg-white/45 shadow-[inset_0_0_12px_rgba(255,255,255,0.6),0_1px_2px_rgba(0,0,0,0.12)] backdrop-blur-[2px]">
        <Fill item={item} className="" tint="border-sand/80 bg-[#D9B77E]/45" />
        {/* The glass reflection streak down the left edge.
            왼쪽 가장자리의 유리 반사 줄. */}
        <span aria-hidden className="absolute top-3 bottom-5 left-[9%] w-[6%] rounded-full bg-white/75" />
        <div className="relative px-[11%]">{children}</div>
      </div>
    </div>
  );
}

// The paper label: name (the hero), • 부족, the memo line, and the readout.
// 종이 라벨: 이름(주인공), • 부족, 메모 한 줄, 잔량 표시.
function PaperLabel({ item, canEdit, onEdit, onFinish, onDelete }: VesselProps) {
  const low = isLow(item);
  const amber = item.remaining_pct <= 25;
  const grams = gramsLabel(item.estimated_g);
  return (
    <div
      data-tin-label=""
      className={cn(
        "@container relative rounded-[3px] bg-label-paper px-2 pt-1.5 pb-2 text-left shadow-[0_1px_2px_rgba(44,29,21,0.3),inset_0_0_0_1px_rgba(120,92,62,0.12)]",
        // With reduced motion the lift is off, so the label rings on hover instead.
        // 동작 줄이기에서는 들림이 없어서 대신 라벨에 테두리가 생긴다.
        canEdit && "motion-reduce:group-hover:ring-2 motion-reduce:group-hover:ring-oak-deep",
      )}
    >
      <span className="sr-only">{KIND_LABELS[item.kind]}</span>
      <div className="flex items-start gap-0.5">
        <p className="line-clamp-2 min-w-0 flex-1 font-heading text-[16px] leading-snug font-semibold tracking-tight wrap-break-word break-keep text-ink sm:text-[17px]">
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
      {low && (
        <span className="mt-0.5 inline-flex items-center gap-1 text-micro font-semibold text-[#9A5B13]">
          <span aria-hidden className="size-1.5 rounded-full bg-[#D97706]" />
          부족
        </span>
      )}
      {item.note && <p className="truncate text-micro text-mocha">{item.note}</p>}
      {/* The readout sits on one line when the label is wide enough, else the
          percentage and the amount stack, so no line ends on a lone "·" (운하 improve.md,
          2026-12-15). The label is the container, so this follows the cell, not the screen.
          라벨이 넉넉하면 잔량 표시가 한 줄, 좁으면 퍼센트와 양이 두 줄로 쌓여 "·"가 줄
          끝에 홀로 남지 않는다 (운하 improve.md, 2026-12-15). 라벨 자체가 기준이라 화면이
          아니라 칸 너비를 따른다. */}
      <p className="mt-1 flex flex-col text-caption whitespace-nowrap tabular-nums @[10rem]:flex-row @[10rem]:items-baseline @[10rem]:gap-x-1">
        <span className={cn("font-semibold", amber ? "text-[#9A5B13]" : "text-ink")}>{item.remaining_pct}%</span>
        <span aria-hidden data-readout-dot="" className="hidden text-taupe @[10rem]:inline">
          ·
        </span>
        <span className="text-mocha">
          {grams ? `${grams} · ` : ""}
          {item.quantity}개
        </span>
      </p>
    </div>
  );
}
