"use client";

import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/relative-time";
import { finishOpenPack, isLow } from "@/lib/pantry-view";
import { ItemMenu, KindPill, LowTag, RemainingGauge } from "./pantry-bits";
import { DeleteItemDialog, PantryItemDialog } from "./pantry-item-dialog";

import type { NewPantryItem, OrderField, PantryItemOut, SortField } from "@/types/pantry";

interface PantryCardListProps {
  items: PantryItemOut[];
  sort: SortField;
  order: OrderField;
  onSortChange: (field: SortField) => void;
  onUpdate: (id: string, updates: Partial<PantryItemOut>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onAdd: (item: NewPantryItem) => Promise<void>;
  // False for members without the 찻장 편집 switch: cards only, no add/edit (ADR-034).
  // 찻장 편집 권한이 없는 일반 부원은 false: 카드만, 추가·수정 없음 (ADR-034).
  canEdit: boolean;
}

export function PantryCardList({ items, sort, order, onSortChange, onUpdate, onDelete, onAdd, canEdit }: PantryCardListProps) {
  const [editingItem, setEditingItem] = useState<PantryItemOut | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const openEdit = (item: PantryItemOut) => setEditingItem(item);
  const openAdd = () => setAdding(true);
  const closeForm = () => {
    setEditingItem(null);
    setAdding(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-between items-center px-1">
        <div className="flex items-center gap-1">
          <select
            value={sort}
            onChange={(e) => onSortChange(e.target.value as SortField)}
            className="bg-transparent text-sm text-taupe font-medium outline-none"
          >
            <option value="updated_at">최근수정순</option>
            <option value="name">이름순</option>
            <option value="remaining_pct">잔량순</option>
          </select>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={order === "asc" ? "오름차순 — 클릭해 내림차순으로" : "내림차순 — 클릭해 오름차순으로"}
            onClick={() => onSortChange(sort)}
            className="text-taupe"
          >
            {order === "asc" ? <ArrowUpIcon className="size-4" /> : <ArrowDownIcon className="size-4" />}
          </Button>
        </div>
        {canEdit && (
          <Button size="sm" onClick={openAdd}>
            + 추가
          </Button>
        )}
      </div>

      <div className="grid gap-3">
        {items.map((item) => {
          const low = isLow(item);
          return (
            <div
              key={item.id}
              onClick={canEdit ? () => openEdit(item) : undefined}
              className={cn(
                "flex flex-col gap-2 rounded-xl border border-hairline bg-canvas p-3.5",
                canEdit && "cursor-pointer transition-colors hover:border-hairline-strong",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="min-w-0 font-semibold text-ink">{item.name}</span>
                  <KindPill kind={item.kind} />
                  {low && <LowTag />}
                </div>
                {canEdit && (
                  <ItemMenu
                    name={item.name}
                    onEdit={() => openEdit(item)}
                    onFinish={() => void onUpdate(item.id, finishOpenPack(item))}
                    onDelete={() => setDeleteId(item.id)}
                    className="-mt-1 -mr-1.5 shrink-0"
                  />
                )}
              </div>
              {/* Tap a step to set what is left in the open pack, without opening the form.
                  칸을 눌러 연 봉지의 남은 양을 바로 바꾼다 (편집 창은 안 열림). */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <RemainingGauge
                  pct={item.remaining_pct}
                  name={item.name}
                  onChange={canEdit ? (pct) => void onUpdate(item.id, { remaining_pct: pct }) : undefined}
                />
                <span className="font-mono text-sm text-ink">{item.remaining_pct}%</span>
                <span className="text-sm text-taupe">{item.quantity}개</span>
                {item.estimated_g !== null && <span className="text-caption text-taupe">{item.estimated_g}g</span>}
              </div>
              <div className="flex items-end justify-between gap-4">
                <div className="line-clamp-1 flex-1 text-caption text-taupe">{item.note || "-"}</div>
                <div className="text-micro whitespace-nowrap text-sand">
                  {item.updated_by.name} · {formatRelativeTime(item.updated_at)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <PantryItemDialog
        open={!!editingItem || adding}
        item={editingItem}
        onClose={closeForm}
        onSave={(fields) => (editingItem ? onUpdate(editingItem.id, fields) : onAdd(fields))}
        onDeleteRequest={(item) => {
          setDeleteId(item.id);
          setEditingItem(null);
        }}
      />
      <DeleteItemDialog itemId={deleteId} onClose={() => setDeleteId(null)} onDelete={onDelete} />
    </div>
  );
}
