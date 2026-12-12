"use client";

import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, Check, X } from "lucide-react";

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
import { formatRelativeTime } from "@/lib/relative-time";
import { finishOpenPack, isLow } from "@/lib/pantry-view";
import { cn } from "@/lib/utils";
import { ItemMenu, KindPill, LowTag, RemainingGauge, kindTint } from "./pantry-bits";

import { parseQuantity } from "@/types/pantry";
import type { NewPantryItem, PantryItemOut, PantryKind, PantryRemainingPct, SortField, OrderField } from "@/types/pantry";

interface PantryTableProps {
  items: PantryItemOut[];
  sort: SortField;
  order: OrderField;
  onSortChange: (field: SortField) => void;
  onUpdate: (id: string, updates: Partial<PantryItemOut>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onAdd: (item: NewPantryItem) => Promise<void>;
  // False for members without the 찻장 편집 switch: plain text, no add/delete (ADR-034).
  // 찻장 편집 권한이 없는 일반 부원은 false: 글자만, 추가·삭제 없음 (ADR-034).
  canEdit: boolean;
}

export function PantryTable({ items, sort, order, onSortChange, onUpdate, onDelete, onAdd, canEdit }: PantryTableProps) {
  const [adding, setAdding] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  
  // New item state
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<PantryKind>("coffee");
  const [newPct, setNewPct] = useState<PantryRemainingPct>(100);
  const [newCapacity, setNewCapacity] = useState<string>("");
  const [newQuantity, setNewQuantity] = useState("1");
  const [newNote, setNewNote] = useState("");

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sort !== field) return null;
    return order === "asc" ? <ArrowUpIcon className="w-3 h-3 ml-1 inline" /> : <ArrowDownIcon className="w-3 h-3 ml-1 inline" />;
  };

  const handleAddSubmit = async () => {
    if (!newName.trim()) return;
    await onAdd({
      name: newName,
      kind: newKind,
      remaining_pct: newPct,
      capacity_g: newCapacity ? parseInt(newCapacity, 10) : null,
      quantity: parseQuantity(newQuantity) ?? 1,
      note: newNote || null,
    });
    setAdding(false);
    setNewName("");
    setNewCapacity("");
    setNewQuantity("1");
    setNewNote("");
  };

  const handleDeleteConfirm = async () => {
    if (deleteId) {
      await onDelete(deleteId);
      setDeleteId(null);
    }
  };

  return (
    <>
      <div className="w-full overflow-x-auto rounded-xl border border-hairline bg-canvas">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-primary-soft text-caption-bold text-primary border-b border-hairline">
              <th 
                className="px-3 py-3 cursor-pointer hover:bg-primary-soft/60"
                onClick={() => onSortChange("name")}
              >
                이름 <SortIcon field="name" />
              </th>
              <th className="px-3 py-3 text-center">종류</th>
              <th className="px-3 py-3" title="봉지·통 수. 남은 양(%)은 연 한 개 기준">수량</th>
              <th 
                className="px-3 py-3 cursor-pointer hover:bg-primary-soft/60"
                onClick={() => onSortChange("remaining_pct")}
              >
                남은 양 <SortIcon field="remaining_pct" />
              </th>
              <th className="px-3 py-3" title="한 봉지·통의 무게">총 용량</th>
              {/* 메모 needs room: hidden on narrow tablets so the row fits and ⋯ stays inside
                (2026-12-13); still editable from lg up.
                메모는 자리를 많이 쓴다. 좁은 태블릿에선 숨겨 줄이 들어맞고 ⋯가 안에
                남는다 (2026-12-13). lg 이상에선 그대로 편집. */}
              <th className="hidden px-3 py-3 lg:table-cell">메모</th>
              <th 
                className="px-3 py-3 cursor-pointer hover:bg-primary-soft/60"
                onClick={() => onSortChange("updated_at")}
              >
                최근 수정 <SortIcon field="updated_at" />
              </th>
              {canEdit && <th className="w-12 py-3 pr-4 pl-1" />}
            </tr>
          </thead>
          <tbody className="text-body-sm">
            {items.map((item) =>
              canEdit ? (
                <EditableRow
                  key={item.id}
                  item={item}
                  onUpdate={(updates) => onUpdate(item.id, updates)}
                  onFinish={() => onUpdate(item.id, finishOpenPack(item))}
                  onDeleteRequest={() => setDeleteId(item.id)}
                />
              ) : (
                <ReadOnlyRow key={item.id} item={item} />
              ),
            )}
            
            {adding && (
              <tr className="border-b border-hairline bg-surface-soft/50">
                <td className="px-3 py-2">
                  <Input 
                    value={newName} 
                    onChange={e => setNewName(e.target.value)} 
                    placeholder="이름" 
                    className="h-8"
                    autoFocus
                  />
                </td>
                <td className="px-3 py-2">
                  <select 
                    value={newKind} 
                    onChange={e => setNewKind(e.target.value as PantryKind)}
                    className="h-8 rounded-md border border-input bg-canvas px-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    <option value="coffee">커피</option>
                    <option value="tea">차</option>
                    <option value="other">기타</option>
                  </select>
                </td>
                <td className="px-3 py-2">
                  <Input
                    value={newQuantity}
                    onChange={e => setNewQuantity(e.target.value)}
                    aria-label="새 항목 수량"
                    type="number"
                    min={0}
                    max={999}
                    className="h-8 w-16"
                  />
                </td>
                <td className="px-3 py-2">
                  <select 
                    value={newPct} 
                    onChange={e => setNewPct(parseInt(e.target.value) as PantryRemainingPct)}
                    className="h-8 rounded-md border border-input bg-canvas px-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    <option value={100}>100%</option>
                    <option value={75}>75%</option>
                    <option value={50}>50%</option>
                    <option value={25}>25%</option>
                    <option value={0}>0%</option>
                  </select>
                </td>
                <td className="px-3 py-2">
                  <Input 
                    value={newCapacity} 
                    onChange={e => setNewCapacity(e.target.value)} 
                    placeholder="ex: 250" 
                    type="number"
                    className="h-8 w-20"
                  />
                </td>
                <td className="hidden px-3 py-2 lg:table-cell">
                  <Input 
                    value={newNote} 
                    onChange={e => setNewNote(e.target.value)} 
                    placeholder="메모" 
                    className="h-8"
                  />
                </td>
                <td className="px-3 py-2 text-taupe text-caption">저장 대기</td>
                <td className="px-3 py-2">
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" aria-label="새 항목 저장" className="h-6 w-6 text-semantic-success" onClick={handleAddSubmit}><Check className="w-4 h-4"/></Button>
                    <Button variant="ghost" size="icon" aria-label="새 항목 취소" className="h-6 w-6 text-taupe" onClick={() => setAdding(false)}><X className="w-4 h-4"/></Button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        
        {canEdit && !adding && (
          <div className="p-2 flex justify-center border-t border-hairline bg-canvas">
            <Button variant="ghost" size="sm" onClick={() => setAdding(true)} className="text-primary hover:bg-primary-soft">
              + 항목 추가
            </Button>
          </div>
        )}
      </div>

      <Dialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>항목 삭제</DialogTitle>
            <DialogDescription>
              정말 이 항목을 삭제하시겠습니까? 복구할 수 없습니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>취소</Button>
            <Button variant="destructive" onClick={handleDeleteConfirm}>삭제</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReadOnlyRow({ item }: { item: PantryItemOut }) {
  const low = isLow(item);
  return (
    <tr className="border-b border-hairline-soft">
      <td className="px-3 py-3">
        <span className="flex items-center gap-1.5 font-medium text-ink">
          {item.name}
          {low && <LowTag />}
        </span>
      </td>
      <td className="px-3 py-3 text-center">
        <KindPill kind={item.kind} />
      </td>
      <td className="px-3 py-3">{item.quantity}개</td>
      <td className="px-3 py-3">
        <div className="flex items-center gap-2">
          <RemainingGauge pct={item.remaining_pct} name={item.name} />
          <span className="font-mono text-sm">{item.remaining_pct}%</span>
          {item.estimated_g !== null && <span className="text-caption text-taupe">{item.estimated_g}g</span>}
        </div>
      </td>
      <td className="px-3 py-3">{item.capacity_g === null ? "-" : `${item.capacity_g}g`}</td>
      <td className="hidden px-3 py-3 text-taupe lg:table-cell">{item.note || "-"}</td>
      <td className="px-3 py-3 text-caption whitespace-nowrap text-taupe">
        {/* Narrow tablets show only the time.
            좁은 태블릿은 시간만. */}
        <span className="hidden lg:inline">{item.updated_by.name} · </span>
        {formatRelativeTime(item.updated_at)}
      </td>
    </tr>
  );
}

function EditableRow({ 
  item, 
  onUpdate, 
  onFinish,
  onDeleteRequest 
}: { 
  item: PantryItemOut, 
  onUpdate: (u: Partial<PantryItemOut>) => void,
  onFinish: () => void,
  onDeleteRequest: () => void 
}) {
  const low = isLow(item);
  const [name, setName] = useState(item.name);
  const [note, setNote] = useState(item.note || "");
  const [capacity, setCapacity] = useState(item.capacity_g?.toString() || "");
  const [quantity, setQuantity] = useState(item.quantity.toString());
  // 다 마심 changes the count from outside this box: follow the saved value
  // (React's "adjust state on prop change" pattern, no effect needed).
  // 다 마심은 이 칸 밖에서 수를 바꾼다. 저장된 값을 따라간다 (effect 없이 prop
  // 변화에 맞춰 state를 고치는 React 방식).
  const [seenQuantity, setSeenQuantity] = useState(item.quantity);
  if (seenQuantity !== item.quantity) {
    setSeenQuantity(item.quantity);
    setQuantity(item.quantity.toString());
  }

  // An empty or out-of-range 수량 is not sent; the field goes back to the saved count.
  // 비었거나 범위 밖인 수량은 보내지 않고, 칸은 저장된 수로 되돌린다.
  const handleQuantityBlur = () => {
    const next = parseQuantity(quantity);
    if (next === null) {
      setQuantity(item.quantity.toString());
      return;
    }
    if (next !== item.quantity) onUpdate({ quantity: next });
  };

  const handleBlur = (
    field: "name" | "capacity_g" | "note",
    value: string | number | null,
  ) => {
    if (item[field] !== value && !(item[field] === null && value === "")) {
      onUpdate({ [field]: value === "" ? null : value } as Partial<PantryItemOut>);
    }
  };

  const timeStr = formatRelativeTime(item.updated_at);

  return (
    <tr className="group border-b border-hairline-soft transition-colors hover:bg-primary-soft/30">
      <td className="px-3 py-2">
        <div className="flex items-center gap-1">
          <Input 
            value={name}
            onChange={e => setName(e.target.value)}
            onBlur={() => handleBlur("name", name)}
            aria-label="항목 이름"
            className="h-8 min-w-20 border-transparent bg-transparent hover:border-input focus:bg-canvas"
          />
          {low && <LowTag />}
        </div>
      </td>
      <td className="px-3 py-2 text-center">
        <select 
          value={item.kind}
          onChange={e => onUpdate({ kind: e.target.value as PantryKind })}
          aria-label={`${item.name} 종류`}
          // A tinted pill so 차/커피/기타 read at a glance (2026-12-13).
          // 차·커피·기타가 한눈에 보이도록 색 알약 (2026-12-13).
          className={cn(
            // Same look as the read-only pill; the focus cue is a soft ring, not a dark
            // border (a click left 차 with a heavy green edge, 2026-12-13).
            // 읽기 전용 알약과 같은 모양. 초점 표시는 옅은 고리 (클릭하면 차에 진한
            // 초록 테두리가 남았다, 2026-12-13).
            // Fixed width with the label centred, so 차 sits in the middle like 커피
            // (운하 2026-12-13); text-align-last centres a select's shown value.
            // 너비를 고정하고 글자를 가운데로 — 차도 커피처럼 가운데 (운하 2026-12-13).
            // text-align-last가 select에 보이는 값을 가운데로 둔다.
            "h-6 w-12 cursor-pointer appearance-none rounded-full border-0 py-0.5 text-center text-caption-bold outline-none [text-align-last:center] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/25",
            kindTint(item.kind),
          )}
        >
          <option value="coffee">커피</option>
          <option value="tea">차</option>
          <option value="other">기타</option>
        </select>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1">
          <Input
            value={quantity}
            onChange={e => setQuantity(e.target.value)}
            onBlur={handleQuantityBlur}
            aria-label={`${item.name} 수량`}
            type="number"
            min={0}
            max={999}
            className="h-8 w-14 px-1.5 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none border-transparent bg-transparent hover:border-input focus:bg-canvas"
          />
          <span className="text-caption text-taupe">개</span>
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-2">
          <RemainingGauge
            pct={item.remaining_pct}
            name={item.name}
            onChange={(pct) => onUpdate({ remaining_pct: pct })}
          />
          <select 
            value={item.remaining_pct}
            aria-label={`${item.name} 남은 양`}
            onChange={e => onUpdate({ remaining_pct: parseInt(e.target.value) as PantryRemainingPct })}
            className="bg-transparent text-sm cursor-pointer outline-none font-mono"
          >
            <option value={100}>100%</option>
            <option value={75}>75%</option>
            <option value={50}>50%</option>
            <option value={25}>25%</option>
            <option value={0}>0%</option>
          </select>
          {item.estimated_g !== null && (
            <span className="text-caption text-taupe ml-1">{item.estimated_g}g</span>
          )}
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1">
          <Input 
            value={capacity}
            onChange={e => setCapacity(e.target.value)}
            onBlur={() => handleBlur("capacity_g", capacity ? parseInt(capacity, 10) : null)}
            aria-label={`${item.name} 총 용량`}
            className="h-8 w-16 px-1.5 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none border-transparent bg-transparent hover:border-input focus:bg-canvas"
            type="number"
          />
          <span className="text-caption text-taupe">g</span>
        </div>
      </td>
      <td className="hidden px-3 py-2 lg:table-cell">
        <Input 
          value={note}
          onChange={e => setNote(e.target.value)}
          onBlur={() => handleBlur("note", note)}
          className="h-8 border-transparent bg-transparent hover:border-input focus:bg-canvas"
          placeholder="-"
        />
      </td>
      <td className="px-3 py-2 text-caption whitespace-nowrap text-taupe">
        {/* Narrow tablets show only the time.
            좁은 태블릿은 시간만. */}
        <span className="hidden lg:inline">{item.updated_by.name} · </span>
        {timeStr}
      </td>
      {/* Shown on hover, and on keyboard focus anywhere in the row.
          마우스를 올리거나 줄 안에 키보드 초점이 있을 때 보인다. */}
      <td className="w-12 py-2 pr-4 pl-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <ItemMenu name={item.name} onFinish={onFinish} onDelete={onDeleteRequest} />
      </td>
    </tr>
  );
}
