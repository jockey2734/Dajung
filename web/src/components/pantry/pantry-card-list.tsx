"use client";

import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { formatRelativeTime } from "@/lib/relative-time";
import { finishOpenPack, isLow } from "@/lib/pantry-view";
import { ItemMenu, KindPill, LowTag, RemainingGauge } from "./pantry-bits";

import { parseQuantity } from "@/types/pantry";
import type { NewPantryItem, OrderField, PantryItemOut, PantryKind, PantryRemainingPct, SortField } from "@/types/pantry";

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

  // Edit / Add form state
  const [formName, setFormName] = useState("");
  const [formKind, setFormKind] = useState<PantryKind>("coffee");
  const [formPct, setFormPct] = useState<PantryRemainingPct>(100);
  const [formCapacity, setFormCapacity] = useState("");
  const [formQuantity, setFormQuantity] = useState("1");
  const [formNote, setFormNote] = useState("");

  const openEdit = (item: PantryItemOut) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormKind(item.kind);
    setFormPct(item.remaining_pct);
    setFormCapacity(item.capacity_g?.toString() || "");
    setFormQuantity(item.quantity.toString());
    setFormNote(item.note || "");
  };

  const openAdd = () => {
    setAdding(true);
    setFormName("");
    setFormKind("coffee");
    setFormPct(100);
    setFormCapacity("");
    setFormQuantity("1");
    setFormNote("");
  };

  const handleSave = async () => {
    if (!formName.trim()) return;
    
    const capacity_g = formCapacity ? parseInt(formCapacity, 10) : null;
    // An unreadable 수량 keeps the saved count (or one pack for a new item).
    // 읽을 수 없는 수량은 저장된 수(새 항목은 한 봉지)를 쓴다.
    const quantity = parseQuantity(formQuantity) ?? editingItem?.quantity ?? 1;
    
    if (editingItem) {
      await onUpdate(editingItem.id, {
        name: formName,
        kind: formKind,
        remaining_pct: formPct,
        capacity_g,
        quantity,
        note: formNote || null
      });
      setEditingItem(null);
    } else if (adding) {
      await onAdd({
        name: formName,
        kind: formKind,
        remaining_pct: formPct,
        capacity_g,
        quantity,
        note: formNote || null
      });
      setAdding(false);
    }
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
                  low={low}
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

      <Dialog open={!!editingItem || adding} onOpenChange={(open) => {
        if (!open) { setEditingItem(null); setAdding(false); }
      }}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{editingItem ? "항목 수정" : "새 항목 추가"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <label className="text-right text-sm font-medium">이름</label>
              <Input 
                value={formName} 
                onChange={e => setFormName(e.target.value)} 
                className="col-span-3" 
                autoFocus
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <label className="text-right text-sm font-medium">종류</label>
              <select 
                value={formKind} 
                onChange={e => setFormKind(e.target.value as PantryKind)}
                className="col-span-3 h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="coffee">커피</option>
                <option value="tea">차</option>
                <option value="other">기타</option>
              </select>
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              {/* With several packs, 잔량 is the open one (운하, 2026-12-05). */}
              {/* 여러 봉지면 잔량은 연 한 개 기준 (운하, 2026-12-05). */}
              <label className="text-right text-sm font-medium">잔량(연 것)</label>
              <select 
                value={formPct} 
                onChange={e => setFormPct(parseInt(e.target.value) as PantryRemainingPct)}
                className="col-span-3 h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value={100}>100%</option>
                <option value={75}>75%</option>
                <option value={50}>50%</option>
                <option value={25}>25%</option>
                <option value={0}>0%</option>
              </select>
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <label className="text-right text-sm font-medium">수량</label>
              <Input
                value={formQuantity}
                onChange={e => setFormQuantity(e.target.value)}
                aria-label="수량"
                className="col-span-3"
                type="number"
                min={0}
                max={999}
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <label className="text-right text-sm font-medium">용량(g)</label>
              <Input 
                value={formCapacity} 
                onChange={e => setFormCapacity(e.target.value)} 
                className="col-span-3" 
                type="number"
                placeholder="예: 250"
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <label className="text-right text-sm font-medium">메모</label>
              <Input 
                value={formNote} 
                onChange={e => setFormNote(e.target.value)} 
                className="col-span-3" 
              />
            </div>
          </div>
          <DialogFooter className="flex justify-between items-center sm:justify-between">
            {editingItem ? (
              <Button 
                variant="ghost" 
                className="text-semantic-error hover:text-semantic-error hover:bg-semantic-error-soft px-2"
                onClick={() => { setDeleteId(editingItem.id); setEditingItem(null); }}
              >
                <Trash2 className="w-4 h-4 mr-2" /> 삭제
              </Button>
            ) : <div />}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setEditingItem(null); setAdding(false); }}>취소</Button>
              <Button onClick={handleSave}>저장</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>항목 삭제</DialogTitle>
            <DialogDescription>
              정말 이 항목을 삭제하시겠습니까?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>취소</Button>
            <Button variant="destructive" onClick={async () => {
              if (deleteId) await onDelete(deleteId);
              setDeleteId(null);
            }}>삭제</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
