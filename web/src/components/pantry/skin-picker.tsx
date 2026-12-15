"use client";

import { Check } from "lucide-react";

import { defaultSkin, PANTRY_SKINS } from "@/lib/pantry-skins";
import { cn } from "@/lib/utils";
import type { PantryKind, PantrySkin } from "@/types/pantry";

import { ContainerArtwork } from "./pantry-vessels";

// A shelf-sized vessel shrunk into a thumbnail (picture only; the name sits below).
// 선반 크기 용기를 줄인 미리 보기 (그림만, 이름은 아래에).
function Thumb({ skin }: { skin: PantrySkin }) {
  return (
    <span aria-hidden className="relative block h-[84px] w-[56px] overflow-hidden">
      <span className="absolute top-0 left-0 flex h-[240px] w-[160px] origin-top-left scale-[0.35] flex-col items-center justify-end">
        <ContainerArtwork skin={skin} remainingPct={75} />
      </span>
    </span>
  );
}

// The 용기 스킨 picker in the add / edit dialog (운하 brief, 2026-12-15): "자동" (the
// kind's default) plus each drawn skin, as native radios so arrow keys move through it.
// 추가·수정 창의 용기 스킨 고르기 (운하 브리프, 2026-12-15): "자동"(종류별 기본)과
// 그려진 스킨들. 진짜 라디오라 화살표 키로 옮겨 다닌다.
export function SkinPicker({
  value,
  onChange,
  kind,
  name,
}: {
  value: PantrySkin | null;
  onChange: (skin: PantrySkin | null) => void;
  kind: PantryKind;
  name: string;
}) {
  const options: { id: PantrySkin | null; label: string; preview: PantrySkin }[] = [
    { id: null, label: "자동 (종류대로)", preview: defaultSkin(kind, name) },
    ...PANTRY_SKINS.filter((skin) => skin.ready).map((skin) => ({ id: skin.id, label: skin.labelKo, preview: skin.id })),
  ];
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">용기 스킨</legend>
      <div className="grid grid-cols-4 gap-1.5">
        {options.map((option) => {
          const checked = value === option.id;
          return (
            <label
              key={option.id ?? "auto"}
              data-skin-option={option.id ?? "auto"}
              className={cn(
                "relative flex cursor-pointer flex-col items-center gap-1 rounded-lg border px-1 pt-2 pb-1.5 text-center transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
                checked ? "border-primary bg-primary-soft ring-1 ring-primary" : "border-hairline hover:border-hairline-strong hover:bg-surface-soft",
              )}
            >
              <input
                type="radio"
                name="pantry-skin"
                className="sr-only"
                checked={checked}
                onChange={() => onChange(option.id)}
              />
              <Thumb skin={option.preview} />
              <span className="text-micro leading-tight break-keep text-ink">{option.label}</span>
              {checked && (
                <span
                  aria-hidden
                  className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground"
                >
                  <Check className="size-3" />
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
