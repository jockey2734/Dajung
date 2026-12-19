"use client";

import { useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KIND_LABELS, finishOpenPack } from "@/lib/pantry-view";
import { cn } from "@/lib/utils";
import type { NewPantryItem, PantryItemOut, PantryRemainingPct } from "@/types/pantry";
import { DeleteItemDialog, PantryItemDialog } from "./pantry-item-dialog";
import { Vessel, gramsLabel } from "./pantry-vessels";
import { BookStack, TeapotSet } from "./shelf-props";

export { gramsLabel };

// 찻장 보기 (운하 2026-12-15): a standing light-oak tea cabinet, the default view. A
// crown on top, at least three shelves, a plinth on a floor shadow; each kind stands
// in its own vessel (pantry-vessels.tsx) with a paper label. Editors tap a vessel for a
// quick edit (25–100%, 수량, 메모); 0% stays with ⋯ 다 마심, the rest with ⋯ 수정.
// 찻장 보기 (운하 2026-12-15): 서 있는 옅은 참나무 찻장, 기본 보기. 위에 처마, 선반은
// 적어도 세 칸, 바닥 그림자 위의 받침. 종류마다 제 용기(pantry-vessels.tsx)에 종이
// 라벨. 편집할 수 있으면 용기를 눌러 빠른 수정(25–100%·수량·메모). 0%는 ⋯ 다 마심,
// 나머지는 ⋯ 수정.

const MIN_SHELVES = 3;

const QUICK_PCTS = [25, 50, 75, 100] as const;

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
      {/* The standing cabinet: crown → oak sides round a recessed back wall → plinth
          → floor shadow. The shelf rows live in the list; planks run wall to wall
          because each cell's plank reaches half a gap past it and the list's side
          padding is exactly that half gap.
          서 있는 찻장: 처마 → 들어간 뒷벽을 감싼 참나무 옆판 → 받침 → 바닥 그림자. 선반
          줄은 목록 안에 있고, 칸마다 판자가 간격 반만큼 나가고 목록 양옆 여백이 딱 그
          반 간격이라 판자가 벽에서 벽까지 닿는다. */}
      <div data-cabinet="" className="relative w-full px-1 pb-5 sm:px-2">
        <div
          aria-hidden
          data-cabinet-crown=""
          className="wood-oak-light relative z-[3] -mx-2.5 h-4 rounded-t-[5px] shadow-[inset_0_1px_0_rgba(255,255,255,0.6),inset_0_-2px_0_rgba(120,86,48,0.25),0_6px_10px_-4px_rgba(70,52,34,0.45)] sm:-mx-3"
        />
        <div aria-hidden className="wood-oak relative z-[2] -mx-1 h-2 shadow-[inset_0_-1px_0_rgba(120,86,48,0.3)]" />
        <div className="wood-oak px-2.5 shadow-[0_18px_34px_-18px_rgba(70,52,34,0.55)] sm:px-3">
          <div className="cabinet-back relative shadow-[inset_0_10px_18px_-6px_rgba(70,52,34,0.28),inset_8px_0_12px_-8px_rgba(70,52,34,0.2),inset_-8px_0_12px_-8px_rgba(70,52,34,0.2)]">
            <ul aria-label="찻장" className="grid grid-cols-2 gap-x-4 px-2 sm:grid-cols-3 sm:gap-x-5 sm:px-2.5 lg:grid-cols-4">
              {items.map((item) => (
                <Compartment key={item.id} id={`pantry-item-${item.id}`}>
                  <Vessel
                    item={item}
                    canEdit={canEdit}
                    onQuick={() => setQuick(item)}
                    onEdit={() => setEditing(item)}
                    onFinish={() => void onUpdate(item.id, finishOpenPack(item))}
                    onDelete={() => setDeleteId(item.id)}
                  />
                </Compartment>
              ))}
              {canEdit && (
                <Compartment>
                  {/* A quiet tin-shaped outline that wakes on hover.
                      마우스를 올리면 깨어나는 조용한 통 모양 윤곽. */}
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    className="mx-auto flex h-[206px] w-[74%] flex-col items-center justify-center gap-1.5 rounded-t-[10px] rounded-b-[6px] border border-dashed border-oak-deep/45 text-caption text-mocha opacity-50 transition-[color,background-color,border-color,opacity] hover:border-oak-deep hover:opacity-100 focus-visible:opacity-100 hover:bg-label-paper/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <Plus aria-hidden className="size-5" />새 차·커피 놓기
                  </button>
                </Compartment>
              )}
              <ShelfFillers cells={items.length + (canEdit ? 1 : 0)} />
            </ul>
          </div>
        </div>
        <div
          aria-hidden
          data-cabinet-plinth=""
          className="wood-oak-deep relative z-[2] -mx-1 h-7 rounded-b-[4px] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),inset_0_3px_0_rgba(70,48,26,0.18)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-[2%] bottom-1 h-5 rounded-[50%] bg-[radial-gradient(closest-side,rgba(52,34,18,0.35),transparent)]"
        />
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

// One shelf cell: warm light from above, the vessel standing on the plank.
// 선반 한 칸: 위에서 내리는 따뜻한 빛, 판자 위에 선 용기.
function Compartment({ id, children, className }: { id?: string; children?: ReactNode; className?: string }) {
  return (
    <li
      id={id}
      className={cn(
        "relative flex h-[17.5rem] flex-col justify-end bg-[radial-gradient(ellipse_75%_45%_at_50%_0,var(--color-shelf-glow),transparent)] pt-5 pb-[15px]",
        className,
      )}
    >
      {children}
      <Plank />
    </li>
  );
}

// A plank in three layers: the light top surface the vessels stand on, the darker
// front lip with a bevel, and the shadow it casts onto the compartment below.
// 세 겹 판자: 용기가 서는 밝은 윗면, 경사 하이라이트가 있는 더 짙은 앞 턱, 아래 칸에
// 지는 그림자.
function Plank() {
  return (
    <>
      <span
        aria-hidden
        className="wood-oak-light absolute inset-x-[-0.5rem] bottom-3 h-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] sm:inset-x-[-0.625rem]"
      />
      <span
        aria-hidden
        data-shelf-ledge=""
        className="wood-oak absolute inset-x-[-0.5rem] bottom-0 z-[2] h-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),inset_0_-1px_0_rgba(90,62,34,0.25)] sm:inset-x-[-0.625rem]"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-[-0.5rem] top-full z-[2] h-4 bg-[linear-gradient(180deg,rgba(70,52,34,0.28),transparent)] sm:inset-x-[-0.625rem]"
      />
    </>
  );
}

// Empty cells that finish the last row and keep at least three shelves, so the cabinet
// always stands whole. A row is 2, 3 or 4 cells by screen, so each filler shows only
// at the widths that need it; the props take their places the same way.
// 마지막 줄을 채우고 선반을 적어도 세 칸 두는 빈 칸. 그래서 찻장이 늘 온전히 선다. 한
// 줄은 화면에 따라 2·3·4칸이라 빈 칸마다 필요한 너비에서만 보이고, 소품도 같은
// 방식으로 자리를 잡는다.
const COLUMNS = [2, 3, 4] as const;
type Columns = (typeof COLUMNS)[number];
type Prop = { columns: Columns; prop: "teapot" | "books" };
const AT_WIDTH: Record<Columns, { show: string; hide: string; only: string }> = {
  2: { show: "flex", hide: "hidden", only: "block sm:hidden" },
  3: { show: "sm:flex", hide: "sm:hidden", only: "hidden sm:block lg:hidden" },
  4: { show: "lg:flex", hide: "lg:hidden", only: "hidden lg:block" },
};

export function fillersNeeded(cells: number, columns: number): number {
  const rows = Math.max(MIN_SHELVES, Math.ceil(cells / columns));
  return rows * columns - cells;
}

function ShelfFillers({ cells }: { cells: number }) {
  const most = Math.max(...COLUMNS.map((columns) => fillersNeeded(cells, columns)));
  return (
    <>
      {Array.from({ length: most }, (_, index) => {
        const props = COLUMNS.flatMap((columns): Prop[] => {
          const need = fillersNeeded(cells, columns);
          // The teapot on the far right of the bottom row; the books at the start of
          // the bottom row when it is empty, else just before the teapot.
          // 자사호는 맨 아래 줄 오른쪽 끝. 책은 맨 아래 줄이 비었으면 그 줄 처음, 아니면
          // 자사호 바로 앞.
          const books = need >= columns ? need - columns : need - 2;
          if (index === need - 1) return [{ columns, prop: "teapot" }];
          if (need >= 2 && index === books) return [{ columns, prop: "books" }];
          return [];
        });
        return (
          <li
            key={index}
            aria-hidden
            data-shelf-filler=""
            className={cn(
              "relative h-[17.5rem] flex-col items-center justify-end bg-[radial-gradient(ellipse_75%_45%_at_50%_0,var(--color-shelf-glow),transparent)] pt-5 pb-[15px]",
              COLUMNS.map((columns) => (index < fillersNeeded(cells, columns) ? AT_WIDTH[columns].show : AT_WIDTH[columns].hide)),
            )}
          >
            {props.map(({ columns, prop }) => (
              <span key={columns} className={cn("w-full", AT_WIDTH[columns].only)}>
                {prop === "teapot" ? <TeapotSet /> : <BookStack />}
              </span>
            ))}
            <Plank />
          </li>
        );
      })}
    </>
  );
}

// Quick edit from a vessel: the open pack in 25% steps, packs, and the memo.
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
