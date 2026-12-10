"use client";

import { useState } from "react";
import { 
  ArrowDownIcon, 
  ArrowUpIcon, 
  MoreHorizontal, 
  Trash2,
  Check,
  X
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatRelativeTime } from "@/lib/relative-time";

import { parseQuantity } from "@/types/pantry";
import type { NewPantryItem, PantryItemOut, PantryKind, PantryRemainingPct, SortField, OrderField } from "@/types/pantry";

function RemainingSegmentBar({ pct, isCoffee }: { pct: PantryRemainingPct, isCoffee: boolean }) {
  const blocks = pct / 25;
  const isWarning = isCoffee && pct <= 25;
  const isDanger = isCoffee && pct === 0;
  
  const colorClass = isDanger 
    ? "bg-semantic-error" 
    : isWarning 
      ? "bg-semantic-warning" 
      : "bg-espresso";
      
  return (
    <div className="flex gap-[2px]">
      {[1, 2, 3, 4, 5].map(i => (
        <div 
          key={i} 
          className={`h-2 w-4 rounded-sm ${i <= blocks ? colorClass : 'bg-muted-token'}`} 
        />
      ))}
    </div>
  )
}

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
      <div className="w-full overflow-x-auto rounded-md border border-card-border bg-canvas">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-primary-soft text-caption-bold text-primary border-b border-hairline">
              <th 
                className="px-4 py-3 cursor-pointer hover:bg-primary-soft/60"
                onClick={() => onSortChange("name")}
              >
                이름 <SortIcon field="name" />
              </th>
              <th className="px-4 py-3">종류</th>
              <th className="px-4 py-3" title="봉지·통 수. 남은 양(%)은 연 한 개 기준">수량</th>
              <th 
                className="px-4 py-3 cursor-pointer hover:bg-primary-soft/60"
                onClick={() => onSortChange("remaining_pct")}
              >
                남은 양 <SortIcon field="remaining_pct" />
              </th>
              <th className="px-4 py-3">용량(g)</th>
              <th className="px-4 py-3">메모</th>
              <th 
                className="px-4 py-3 cursor-pointer hover:bg-primary-soft/60"
                onClick={() => onSortChange("updated_at")}
              >
                수정 <SortIcon field="updated_at" />
              </th>
              {canEdit && <th className="px-4 py-3 w-10"></th>}
            </tr>
          </thead>
          <tbody className="text-body-sm">
            {items.map((item) =>
              canEdit ? (
                <EditableRow
                  key={item.id}
                  item={item}
                  onUpdate={(updates) => onUpdate(item.id, updates)}
                  onDeleteRequest={() => setDeleteId(item.id)}
                />
              ) : (
                <ReadOnlyRow key={item.id} item={item} />
              ),
            )}
            
            {adding && (
              <tr className="border-b border-hairline bg-surface-soft/50">
                <td className="px-4 py-2">
                  <Input 
                    value={newName} 
                    onChange={e => setNewName(e.target.value)} 
                    placeholder="이름" 
                    className="h-8"
                    autoFocus
                  />
                </td>
                <td className="px-4 py-2">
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
                <td className="px-4 py-2">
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
                <td className="px-4 py-2">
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
                <td className="px-4 py-2">
                  <Input 
                    value={newCapacity} 
                    onChange={e => setNewCapacity(e.target.value)} 
                    placeholder="ex: 250" 
                    type="number"
                    className="h-8 w-20"
                  />
                </td>
                <td className="px-4 py-2">
                  <Input 
                    value={newNote} 
                    onChange={e => setNewNote(e.target.value)} 
                    placeholder="메모" 
                    className="h-8"
                  />
                </td>
                <td className="px-4 py-2 text-taupe text-caption">저장 대기</td>
                <td className="px-4 py-2">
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

const KIND_LABELS: Record<PantryKind, string> = { coffee: "커피", tea: "차", other: "기타" };

function ReadOnlyRow({ item }: { item: PantryItemOut }) {
  return (
    <tr className="border-b border-hairline">
      <td className="px-4 py-3 font-medium text-espresso">{item.name}</td>
      <td className="px-4 py-3">{KIND_LABELS[item.kind]}</td>
      <td className="px-4 py-3">{item.quantity}개</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <RemainingSegmentBar pct={item.remaining_pct} isCoffee={item.kind === "coffee"} />
          <span className="font-mono text-sm">{item.remaining_pct}%</span>
          {item.estimated_g !== null && (
            <span className="text-caption text-taupe ml-1">{item.estimated_g}g</span>
          )}
        </div>
      </td>
      <td className="px-4 py-3">{item.capacity_g ?? "-"}</td>
      <td className="px-4 py-3 text-taupe">{item.note || "-"}</td>
      <td className="px-4 py-3 text-caption text-taupe whitespace-nowrap">
        {item.updated_by.name} · {formatRelativeTime(item.updated_at)}
      </td>
    </tr>
  );
}

function EditableRow({ 
  item, 
  onUpdate, 
  onDeleteRequest 
}: { 
  item: PantryItemOut, 
  onUpdate: (u: Partial<PantryItemOut>) => void,
  onDeleteRequest: () => void 
}) {
  const [name, setName] = useState(item.name);
  const [note, setNote] = useState(item.note || "");
  const [capacity, setCapacity] = useState(item.capacity_g?.toString() || "");
  const [quantity, setQuantity] = useState(item.quantity.toString());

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
    <tr className="border-b border-hairline hover:bg-primary-soft/40 transition-colors group">
      <td className="px-4 py-2">
        <Input 
          value={name}
          onChange={e => setName(e.target.value)}
          onBlur={() => handleBlur("name", name)}
          className="h-8 border-transparent bg-transparent hover:border-input focus:bg-canvas"
        />
      </td>
      <td className="px-4 py-2">
        <select 
          value={item.kind}
          onChange={e => onUpdate({ kind: e.target.value as PantryKind })}
          className="h-8 bg-transparent text-sm cursor-pointer outline-none"
        >
          <option value="coffee">커피</option>
          <option value="tea">차</option>
          <option value="other">기타</option>
        </select>
      </td>
      <td className="px-4 py-2">
        <div className="flex items-center gap-1">
          <Input
            value={quantity}
            onChange={e => setQuantity(e.target.value)}
            onBlur={handleQuantityBlur}
            aria-label={`${item.name} 수량`}
            type="number"
            min={0}
            max={999}
            className="h-8 w-16 border-transparent bg-transparent hover:border-input focus:bg-canvas"
          />
          <span className="text-caption text-taupe">개</span>
        </div>
      </td>
      <td className="px-4 py-2">
        <div className="flex items-center gap-2">
          <RemainingSegmentBar pct={item.remaining_pct} isCoffee={item.kind === "coffee"} />
          <select 
            value={item.remaining_pct}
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
      <td className="px-4 py-2">
        <Input 
          value={capacity}
          onChange={e => setCapacity(e.target.value)}
          onBlur={() => handleBlur("capacity_g", capacity ? parseInt(capacity, 10) : null)}
          className="h-8 w-20 border-transparent bg-transparent hover:border-input focus:bg-canvas"
          type="number"
        />
      </td>
      <td className="px-4 py-2">
        <Input 
          value={note}
          onChange={e => setNote(e.target.value)}
          onBlur={() => handleBlur("note", note)}
          className="h-8 border-transparent bg-transparent hover:border-input focus:bg-canvas"
          placeholder="-"
        />
      </td>
      <td className="px-4 py-2 text-caption text-taupe whitespace-nowrap">
        {item.updated_by.name} · {timeStr}
      </td>
      <td className="px-4 py-2 opacity-0 group-hover:opacity-100 transition-opacity">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-taupe hover:text-espresso">
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onDeleteRequest} className="text-semantic-error focus:text-semantic-error focus:bg-semantic-error-soft">
              <Trash2 className="w-4 h-4 mr-2" /> 삭제
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}
