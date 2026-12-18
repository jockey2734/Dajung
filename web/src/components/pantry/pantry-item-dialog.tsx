"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { parseQuantity } from "@/types/pantry";
import type { NewPantryItem, PantryItemOut, PantryKind, PantryRemainingPct, PantrySkin } from "@/types/pantry";

import { PantryChanges } from "./pantry-changes";
import { SkinPicker } from "./skin-picker";

// The full add / edit form for one 찻장 item, shared by the phone cards and the shelf
// (2026-12-15: pulled out of pantry-card-list so the shelf can add and edit too).
// 찻장 항목 하나의 전체 추가·수정 폼. 휴대폰 카드와 찻장 보기가 같이 쓴다 (2026-12-15:
// 찻장 보기도 추가·수정하도록 pantry-card-list에서 꺼냈다).
export function PantryItemDialog({
  open,
  item,
  onClose,
  onSave,
  onDeleteRequest,
}: {
  open: boolean;
  // null = a new item.
  // null = 새 항목.
  item: PantryItemOut | null;
  onClose: () => void;
  onSave: (fields: NewPantryItem) => Promise<void>;
  onDeleteRequest?: (item: PantryItemOut) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-[425px]">
        {/* Keyed so each open starts from the item's saved values.
            열 때마다 항목의 저장된 값에서 시작하도록 key를 준다. */}
        {open && <ItemForm key={item?.id ?? "new"} item={item} onClose={onClose} onSave={onSave} onDeleteRequest={onDeleteRequest} />}
      </DialogContent>
    </Dialog>
  );
}

function ItemForm({
  item,
  onClose,
  onSave,
  onDeleteRequest,
}: {
  item: PantryItemOut | null;
  onClose: () => void;
  onSave: (fields: NewPantryItem) => Promise<void>;
  onDeleteRequest?: (item: PantryItemOut) => void;
}) {
  const [formName, setFormName] = useState(item?.name ?? "");
  const [formKind, setFormKind] = useState<PantryKind>(item?.kind ?? "coffee");
  const [formPct, setFormPct] = useState<PantryRemainingPct>(item?.remaining_pct ?? 100);
  const [formCapacity, setFormCapacity] = useState(item?.capacity_g?.toString() ?? "");
  const [formQuantity, setFormQuantity] = useState(item ? item.quantity.toString() : "1");
  const [formNote, setFormNote] = useState(item?.note ?? "");
  const [formSkin, setFormSkin] = useState<PantrySkin | null>(item?.skin ?? null);

  const handleSave = async () => {
    if (!formName.trim()) return;
    const capacity_g = formCapacity ? parseInt(formCapacity, 10) : null;
    // An unreadable 수량 keeps the saved count (or one pack for a new item).
    // 읽을 수 없는 수량은 저장된 수(새 항목은 한 봉지)를 쓴다.
    const quantity = parseQuantity(formQuantity) ?? item?.quantity ?? 1;
    await onSave({
      name: formName,
      kind: formKind,
      remaining_pct: formPct,
      capacity_g,
      quantity,
      note: formNote || null,
      skin: formSkin,
    });
    onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{item ? "항목 수정" : "새 항목 추가"}</DialogTitle>
      </DialogHeader>
      <div className="grid gap-4 py-4">
        <div className="grid grid-cols-4 items-center gap-4">
          <label className="text-right text-sm font-medium">이름</label>
          <Input value={formName} onChange={(e) => setFormName(e.target.value)} className="col-span-3" autoFocus />
        </div>
        <div className="grid grid-cols-4 items-center gap-4">
          <label className="text-right text-sm font-medium">종류</label>
          <select
            value={formKind}
            onChange={(e) => setFormKind(e.target.value as PantryKind)}
            className="col-span-3 h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="coffee">커피</option>
            <option value="tea">차</option>
            <option value="other">기타</option>
          </select>
        </div>
        <div className="grid grid-cols-4 items-center gap-4">
          {/* With several packs, 잔량 is the open one (운하, 2026-12-05).
              여러 봉지면 잔량은 연 한 개 기준 (운하, 2026-12-05). */}
          <label className="text-right text-sm font-medium">잔량(연 것)</label>
          <select
            value={formPct}
            onChange={(e) => setFormPct(parseInt(e.target.value) as PantryRemainingPct)}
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
            onChange={(e) => setFormQuantity(e.target.value)}
            aria-label="수량"
            className="col-span-3"
            type="number"
            min={0}
            max={999}
          />
        </div>
        <div className="grid grid-cols-4 items-center gap-4">
          <label className="text-right text-sm font-medium">개당 용량(g)</label>
          <Input
            value={formCapacity}
            onChange={(e) => setFormCapacity(e.target.value)}
            className="col-span-3"
            type="number"
            placeholder="한 봉지·통, 예: 250"
          />
        </div>
        <div className="grid grid-cols-4 items-center gap-4">
          <label className="text-right text-sm font-medium">메모</label>
          <Input value={formNote} onChange={(e) => setFormNote(e.target.value)} className="col-span-3" />
        </div>
        <SkinPicker value={formSkin} onChange={setFormSkin} kind={formKind} name={formName} />
        {/* Change history of a saved item (운하 2026-12-18); a new item has none yet.
            저장된 항목의 변경 기록 (운하 2026-12-18). 새 항목은 아직 없다. */}
        {item && <PantryChanges itemId={item.id} />}
      </div>
      <DialogFooter className="flex items-center justify-between sm:justify-between">
        {item && onDeleteRequest ? (
          <Button
            variant="ghost"
            className="px-2 text-semantic-error hover:bg-semantic-error-soft hover:text-semantic-error"
            onClick={() => onDeleteRequest(item)}
          >
            <Trash2 className="mr-2 h-4 w-4" /> 삭제
          </Button>
        ) : (
          <div />
        )}
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button onClick={() => void handleSave()}>저장</Button>
        </div>
      </DialogFooter>
    </>
  );
}

// Delete confirmation for one item.
// 항목 하나의 삭제 확인.
export function DeleteItemDialog({
  itemId,
  onClose,
  onDelete,
}: {
  itemId: string | null;
  onClose: () => void;
  onDelete: (id: string) => Promise<void>;
}) {
  return (
    <Dialog open={itemId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>항목 삭제</DialogTitle>
          <DialogDescription>정말 이 항목을 삭제하시겠습니까?</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button
            variant="destructive"
            onClick={async () => {
              if (itemId) await onDelete(itemId);
              onClose();
            }}
          >
            삭제
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
