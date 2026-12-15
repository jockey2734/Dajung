"use client";

import { useState } from "react";
import { Coffee, Leaf, Minus, Package, Plus, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KIND_LABELS, finishOpenPack, isLow } from "@/lib/pantry-view";
import { cn } from "@/lib/utils";
import type { NewPantryItem, PantryItemOut, PantryKind, PantryRemainingPct } from "@/types/pantry";
import { ItemMenu, kindTint } from "./pantry-bits";
import { DeleteItemDialog, PantryItemDialog } from "./pantry-item-dialog";

// 찻장 보기 (운하 2026-12-15): tins standing on shelf rows, the default view. Each tin
// has a lid tinted by kind, its name like a paper label, how full the open pack is,
// about how many grams are left and how many packs. Editors tap a tin for a quick
// edit (25–100%, 수량, 메모); 0% stays with ⋯ 다 마심, the rest with ⋯ 수정.
// 찻장 보기 (운하 2026-12-15): 선반 줄에 선 통들, 기본 보기. 통마다 종류 색 뚜껑, 종이
// 라벨 같은 이름, 연 봉지가 얼마나 찼는지, 대략 남은 그램과 봉지 수. 편집할 수 있으면
// 통을 눌러 빠른 수정(25–100%·수량·메모). 0%는 ⋯ 다 마심, 나머지는 ⋯ 수정.

// Lid and level bar share one colour per kind, so each tin reads as one piece
// (운하 2026-12-15): sage for 차, roasted brown for 커피, sand for 기타. Amber is kept
// for a pack running low.
// 뚜껑과 잔량 막대가 종류마다 같은 색이라 통 하나로 읽힌다 (운하 2026-12-15): 차는
// 세이지, 커피는 볶은 갈색, 기타는 모래색. 호박색은 곧 떨어질 봉지에만.
const KIND_COLOURS: Record<PantryKind, string> = {
  tea: "bg-tea-green",
  coffee: "bg-mocha",
  other: "bg-sand",
};

// What is left fills the tin from the bottom in its kind's tint, with a thin level
// line on top; amber when the open pack is at 25% or less (운하 2026-12-15, it was a
// progress bar).
// 남은 양이 종류 색으로 통 아래부터 차오르고, 위에 얇은 수위선이 있다. 연 봉지가
// 25% 이하면 호박색 (운하 2026-12-15, 전에는 진행 막대).
const FILL_TINTS: Record<PantryKind, string> = {
  tea: "bg-tea-green/12 border-tea-green/35",
  coffee: "bg-mocha/12 border-mocha/35",
  other: "bg-sand/15 border-sand/50",
};
const LOW_FILL = "bg-[#D97706]/14 border-[#D97706]/45";

// A line icon in a soft kind-tinted circle instead of a repeated text pill.
// 반복되는 글자 알약 대신 옅은 종류 색 원 안의 선 아이콘.
const KIND_ICONS: Record<PantryKind, LucideIcon> = {
  tea: Leaf,
  coffee: Coffee,
  other: Package,
};

function KindIcon({ kind }: { kind: PantryKind }) {
  const Icon = KIND_ICONS[kind];
  return (
    <span
      role="img"
      aria-label={KIND_LABELS[kind]}
      title={KIND_LABELS[kind]}
      className={cn("pointer-events-auto inline-flex size-7 shrink-0 items-center justify-center rounded-full", kindTint(kind))}
    >
      <Icon aria-hidden className="size-3.5" strokeWidth={1.75} />
    </span>
  );
}

const QUICK_PCTS = [25, 50, 75, 100] as const;

// "약 875g": the open pack is only known in 25% steps, so the grams are a guess.
// "약 875g": 연 봉지는 25% 단위로만 알아서 그램은 짐작이다.
export function gramsLabel(grams: number | null): string | null {
  if (grams === null) return null;
  return grams >= 1000 ? `약 ${(grams / 1000).toFixed(1).replace(/\.0$/, "")}kg` : `약 ${grams}g`;
}

export function PantryShelf({
  items,
  canEdit,
  onUpdate,
  onAdd,
  onDelete,
}: {
  items: PantryItemOut[];
  canEdit: boolean;
  onUpdate: (id: string, updates: Partial<PantryItemOut>) => Promise<void>;
  onAdd: (item: NewPantryItem) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [quick, setQuick] = useState<PantryItemOut | null>(null);
  const [editing, setEditing] = useState<PantryItemOut | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  return (
    <>
      {/* A wooden cabinet (운하 2026-12-15): a light-oak frame round a deeper back
          wall with inner depth. The planks run wall to wall: each tin's plank reaches
          half a gap past it, and the list's side padding is exactly that half gap.
          나무 찻장 (운하 2026-12-15): 옅은 참나무 틀 안에 안쪽 깊이가 있는 조금 더 짙은
          뒷벽. 판자는 벽에서 벽까지: 통마다 판자가 간격 반만큼 나가고, 목록 양옆 여백이
          딱 그 반 간격이다. */}
      <div
        data-cabinet=""
        className="rounded-2xl border-[10px] border-oak bg-cabinet-wall pt-6 shadow-[inset_0_10px_24px_rgba(70,52,34,0.08),0_14px_30px_-16px_rgba(70,52,34,0.45)] sm:pt-7"
      >
      <ul aria-label="찻장" className="grid grid-cols-2 gap-x-5 gap-y-8 px-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((item) => (
          <li key={item.id} className="relative flex flex-col pb-3">
            <Tin
              item={item}
              canEdit={canEdit}
              onQuick={() => setQuick(item)}
              onEdit={() => setEditing(item)}
              onFinish={() => void onUpdate(item.id, finishOpenPack(item))}
              onDelete={() => setDeleteId(item.id)}
            />
            <Ledge />
          </li>
        ))}
        {canEdit && (
          <li className="relative flex flex-col pb-3">
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex min-h-44 flex-1 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-oak/70 text-body-sm text-taupe/70 transition-colors hover:border-oak-deep hover:bg-canvas/40 hover:text-mocha focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Plus aria-hidden className="size-5" />새 차·커피 놓기
            </button>
            <Ledge />
          </li>
        )}
        <ShelfFillers cells={items.length + (canEdit ? 1 : 0)} />
      </ul>
      </div>

      <QuickEditDialog
        item={quick}
        onClose={() => setQuick(null)}
        onSave={async (updates) => {
          if (quick) await onUpdate(quick.id, updates);
          setQuick(null);
        }}
        onFullEdit={() => {
          setEditing(quick);
          setQuick(null);
        }}
      />
      <PantryItemDialog
        open={editing !== null || adding}
        item={editing}
        onClose={() => {
          setEditing(null);
          setAdding(false);
        }}
        onSave={(fields) => (editing ? onUpdate(editing.id, fields) : onAdd(fields))}
        onDeleteRequest={(item) => {
          setDeleteId(item.id);
          setEditing(null);
        }}
      />
      <DeleteItemDialog itemId={deleteId} onClose={() => setDeleteId(null)} onDelete={onDelete} />
    </>
  );
}

// A thin shelf ledge under each tin; neighbours' ledges meet across the gap, so a row
// reads as one shelf without measuring how many tins fit. Tins sit right on it, and
// it casts a soft shadow onto the back wall below (운하 2026-12-15).
// 통마다 아래 얇은 선반. 이웃 선반이 간격에서 만나 한 줄이 한 선반으로 보인다 — 한 줄에
// 몇 개 들어가는지 재지 않아도 된다. 통이 바로 위에 앉고, 아래로 옅은 그림자가
// 진다 (운하 2026-12-15).
function Ledge() {
  return (
    <span
      aria-hidden
      data-shelf-ledge=""
      className="absolute inset-x-[-0.625rem] bottom-0 h-3 bg-oak shadow-[inset_0_1px_0_rgba(255,255,255,0.55),inset_0_-1px_0_rgba(120,92,62,0.18),0_10px_14px_-8px_rgba(70,52,34,0.45)]"
    />
  );
}

// Empty cells that carry the ledge to the end of the last row. The row is 2, 3 or 4
// tins wide by screen, so each filler shows only at the widths where it is needed.
// 마지막 줄 끝까지 선반을 잇는 빈 칸. 한 줄은 화면에 따라 2·3·4칸이라, 빈 칸마다
// 필요한 너비에서만 보인다.
const FILLER_CLASSES = (index: number, cells: number) => {
  const need = (columns: number) => (columns - (cells % columns)) % columns;
  return cn(
    index < need(2) ? "flex" : "hidden",
    index < need(3) ? "sm:flex" : "sm:hidden",
    index < need(4) ? "lg:flex" : "lg:hidden",
  );
};

function ShelfFillers({ cells }: { cells: number }) {
  if (cells === 0) return null;
  return (
    <>
      {[0, 1, 2].map((index) => (
        <li key={index} aria-hidden data-shelf-filler="" className={cn("relative pb-3", FILLER_CLASSES(index, cells))}>
          <Ledge />
        </li>
      ))}
    </>
  );
}

function Tin({
  item,
  canEdit,
  onQuick,
  onEdit,
  onFinish,
  onDelete,
}: {
  item: PantryItemOut;
  canEdit: boolean;
  onQuick: () => void;
  onEdit: () => void;
  onFinish: () => void;
  onDelete: () => void;
}) {
  const low = isLow(item);
  const amber = item.remaining_pct <= 25;
  const grams = gramsLabel(item.estimated_g);
  return (
    <article
      data-tin={item.kind}
      aria-label={item.name}
      className={cn(
        "relative flex min-h-44 flex-1 flex-col overflow-hidden rounded-lg border border-hairline bg-canvas shadow-[0_1px_2px_rgba(66,42,30,0.06),0_3px_3px_-2px_rgba(66,42,30,0.22)]",
        canEdit && "transition-[border-color,transform] hover:-translate-y-0.5 hover:border-hairline-strong",
      )}
    >
      {/* The lid, with a thin seam under it.
          뚜껑, 그 아래 얇은 이음선. */}
      <span
        aria-hidden
        data-tin-lid=""
        className={cn("h-2.5 shrink-0 shadow-[0_1px_0_rgba(44,29,21,0.18)]", KIND_COLOURS[item.kind])}
      />
      <span
        role="img"
        aria-label={`연 봉지 ${item.remaining_pct}% 남음`}
        data-tin-fill=""
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 border-t transition-[height] duration-500",
          item.remaining_pct === 0 && "border-t-0",
          amber ? LOW_FILL : FILL_TINTS[item.kind],
        )}
        style={{ height: `calc((100% - 0.625rem) * ${item.remaining_pct / 100})` }}
      />
      {/* The whole tin is the quick-edit button; the ⋯ menu sits above it.
          통 전체가 빠른 수정 버튼이고 ⋯ 메뉴는 그 위에 있다. */}
      {canEdit && (
        <button
          type="button"
          aria-label={`${item.name} 빠르게 수정`}
          onClick={onQuick}
          className="absolute inset-0 z-0 rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
        />
      )}
      <div className="pointer-events-none relative flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="flex min-h-8 items-center gap-1.5">
          <KindIcon kind={item.kind} />
          {low && (
            <span className="inline-flex items-center gap-1 text-micro font-semibold text-[#9A5B13]">
              <span aria-hidden className="size-1.5 rounded-full bg-[#D97706]" />
              부족
            </span>
          )}
          {canEdit && (
            <ItemMenu
              name={item.name}
              onEdit={onEdit}
              onFinish={onFinish}
              onDelete={onDelete}
              className="pointer-events-auto relative z-10 -mr-1.5 ml-auto"
            />
          )}
        </div>
        {/* The name is the label's hero; a memo sits under it like a tasting note.
            이름이 라벨의 주인공이고, 메모는 그 아래 시음 노트처럼 한 줄. */}
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="line-clamp-2 font-heading text-[19px] leading-snug font-semibold tracking-tight break-keep text-ink">
            {item.name}
          </p>
          {item.note && <p className="truncate text-caption text-taupe">{item.note}</p>}
        </div>
        <div className="mt-auto flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2 text-caption">
            <span className={cn("font-semibold tabular-nums", amber ? "text-[#9A5B13]" : "text-ink")}>
              {item.remaining_pct}%
            </span>
            <span className="truncate text-taupe tabular-nums">
              {grams ? `${grams} · ` : ""}
              {item.quantity}개
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}

// Quick edit from a tin: the open pack in 25% steps, packs, and the memo.
// 통에서 빠른 수정: 연 봉지 25% 단위, 봉지 수, 메모.
function QuickEditDialog({
  item,
  onClose,
  onSave,
  onFullEdit,
}: {
  item: PantryItemOut | null;
  onClose: () => void;
  onSave: (updates: Partial<PantryItemOut>) => Promise<void>;
  onFullEdit: () => void;
}) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[380px]">
        {item && <QuickForm key={item.id} item={item} onClose={onClose} onSave={onSave} onFullEdit={onFullEdit} />}
      </DialogContent>
    </Dialog>
  );
}

function QuickForm({
  item,
  onClose,
  onSave,
  onFullEdit,
}: {
  item: PantryItemOut;
  onClose: () => void;
  onSave: (updates: Partial<PantryItemOut>) => Promise<void>;
  onFullEdit: () => void;
}) {
  const [pct, setPct] = useState<PantryRemainingPct>(item.remaining_pct);
  const [quantity, setQuantity] = useState(item.quantity);
  const [note, setNote] = useState(item.note ?? "");
  return (
    <>
      <DialogHeader>
        <DialogTitle>{item.name}</DialogTitle>
        <p className="text-caption text-taupe">{KIND_LABELS[item.kind]}</p>
      </DialogHeader>
      <div className="flex flex-col gap-4 py-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-body-sm-medium text-mocha">연 봉지 남은 양</span>
          <div role="group" aria-label="연 봉지 남은 양" className="grid grid-cols-4 gap-1.5">
            {QUICK_PCTS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={pct === value}
                onClick={() => setPct(value)}
                className={cn(
                  "h-10 rounded-lg border text-body-sm font-medium tabular-nums transition-colors",
                  pct === value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-hairline bg-canvas text-mocha hover:border-hairline-strong hover:text-ink",
                )}
              >
                {value}%
              </button>
            ))}
          </div>
          <p className="text-micro text-taupe">다 쓴 봉지는 ⋯ 메뉴의 &lsquo;다 마심&rsquo;으로 정리합니다.</p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-body-sm-medium text-mocha">수량</span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="수량 하나 줄이기"
              disabled={quantity <= 0}
              onClick={() => setQuantity((n) => Math.max(0, n - 1))}
            >
              <Minus className="size-4" />
            </Button>
            <span aria-live="polite" className="w-10 text-center text-body font-semibold tabular-nums">
              {quantity}개
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="수량 하나 늘리기"
              disabled={quantity >= 999}
              onClick={() => setQuantity((n) => Math.min(999, n + 1))}
            >
              <Plus className="size-4" />
            </Button>
          </div>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-body-sm-medium text-mocha">메모</span>
          <Input value={note} onChange={(event) => setNote(event.target.value)} aria-label="메모" />
        </label>
      </div>
      <DialogFooter className="flex items-center justify-between sm:justify-between">
        <Button variant="ghost" className="px-2 text-taupe" onClick={onFullEdit}>
          자세히 수정
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button onClick={() => void onSave({ remaining_pct: pct, quantity, note: note || null })}>저장</Button>
        </div>
      </DialogFooter>
    </>
  );
}
