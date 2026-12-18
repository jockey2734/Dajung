"use client";

import { useEffect, useRef, useState } from "react";
import { LayoutGrid, List, Plus } from "lucide-react";
import { EmptyState } from "@/components/shell/empty-state";
import { usePantry } from "@/lib/use-pantry";
import { CoffeeAlertBanner } from "./coffee-alert-banner";
import { PantryTable } from "./pantry-table";
import { PantryCardList } from "./pantry-card-list";
import { PantryItemDialog } from "./pantry-item-dialog";
import { PantryShelf } from "./pantry-shelf";
import { PantryToolbar } from "./pantry-toolbar";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { filterPantry, isLow, pantryCounts, type KindFilter } from "@/lib/pantry-view";

// canEdit: executives, or a member given the 찻장 편집 switch (ADR-034). The API
// enforces the same rule; this only hides controls that would get a 403.
// canEdit: 집행부, 또는 찻장 편집 스위치를 받은 일반 부원 (ADR-034). API가 같은
// 규칙을 지키고, 여기서는 403을 받을 버튼만 숨긴다.
// 찻장 보기 (shelf) is the default; 목록 보기 keeps the table / phone cards for quick
// bulk edits. The choice is remembered on this device (운하 2026-12-15).
// 찻장 보기(선반)가 기본, 목록 보기는 빠른 일괄 수정용 표·휴대폰 카드. 고른 보기는 이
// 기기에 기억한다 (운하 2026-12-15).
export type PantryView = "shelf" | "list";
const VIEW_KEY = "dajung.pantry.view";

export function PantryClient({ canEdit }: { canEdit: boolean }) {
  const { 
    items, 
    alert, 
    loading, 
    error, 
    sort, 
    order, 
    setSort, 
    setOrder, 
    updateItem, 
    addItem, 
    deleteItem 
  } = usePantry();

  // Kind pills and name search filter on the client (2026-12-13).
  // 종류 알약과 이름 검색은 브라우저에서 바로 거른다 (2026-12-13).
  const [kind, setKind] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  // 부족 N개 is also a filter (운하 2026-12-15).
  // 부족 N개도 거르기다 (운하 2026-12-15).
  const [lowOnly, setLowOnly] = useState(false);
  const shown = filterPantry(items, kind, query).filter((item) => !lowOnly || isLow(item));
  // One add button in the header for every view (운하 2026-12-15).
  // 모든 보기에 머리의 추가 버튼 하나 (운하 2026-12-15).
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<PantryView>("shelf");
  const [hashTick, setHashTick] = useState(0);
  useEffect(() => {
    if (window.localStorage.getItem(VIEW_KEY) === "list") setView("list");
  }, []);
  const pickView = (next: PantryView) => {
    setView(next);
    window.localStorage.setItem(VIEW_KEY, next);
  };

  // Quick navigation (Ctrl+K) opens /pantry#pantry-item-<id>: clear filters if
  // needed, scroll to the item, and flash a ring so the eye finds it (운하 2026-12-18).
  // 빠른 이동(Ctrl+K)은 /pantry#pantry-item-<id>로 연다: 걸러내고 있으면 풀고, 항목으로
  // 굴려 내려가 반짝 고리를 보여 준다 (운하 2026-12-18).
  const focusedRef = useRef("");
  useEffect(() => {
    const onHash = () => setHashTick((n) => n + 1);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    const match = window.location.hash.match(/^#pantry-item-(.+)$/);
    if (!match) {
      focusedRef.current = "";
      return;
    }
    const id = decodeURIComponent(match[1]);
    const key = `${id}:${hashTick}`;
    if (focusedRef.current === key) return;
    const wide = window.matchMedia?.("(min-width: 768px)").matches ?? true;
    const tableId = `pantry-item-${id}-table`;
    const cardId = `pantry-item-${id}`;
    const el =
      (view === "list" && wide ? document.getElementById(tableId) : document.getElementById(cardId)) ??
      document.getElementById(tableId) ??
      document.getElementById(cardId);
    if (!el) {
      if (kind !== "all" || query !== "" || lowOnly) {
        setKind("all");
        setQuery("");
        setLowOnly(false);
      }
      return;
    }
    focusedRef.current = key;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    el.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "center" });
    el.classList.add("ring-2", "ring-primary", "ring-offset-2", "ring-offset-canvas");
    el.setAttribute("data-pantry-focus", "true");
    window.setTimeout(() => {
      el.classList.remove("ring-2", "ring-primary", "ring-offset-2", "ring-offset-canvas");
      el.removeAttribute("data-pantry-focus");
    }, 2400);
  }, [items, view, kind, query, lowOnly, hashTick]);

  const handleSortChange = (field: "updated_at" | "name" | "remaining_pct") => {
    if (sort === field) {
      setOrder(order === "asc" ? "desc" : "asc");
    } else {
      setSort(field);
      setOrder("desc");
    }
  };

  const addButton = canEdit && (
    <Button size="sm" aria-label="항목 추가" onClick={() => setAdding(true)} className="h-8 shrink-0">
      <Plus className="size-4" />
      <span className="hidden sm:inline">항목 추가</span>
    </Button>
  );

  if (loading && items.length === 0) {
    return <div className="p-8 text-center text-taupe">로딩 중...</div>;
  }

  return (
    <div className="flex flex-col gap-4 w-full max-w-5xl mx-auto p-4 sm:p-6 pb-20">
      {/* No header box (운하 2026-12-15): the top nav and the phone tab bar already
          mark 찻장, so the title stays for screen readers only and the actions live
          in the toolbar row.
          머리 상자 없음 (운하 2026-12-15): 위 메뉴와 휴대폰 탭바가 이미 찻장을 표시해,
          제목은 화면 읽기용으로만 남고 동작은 도구 막대 줄에 있다. */}
      <h1 className="sr-only">다정 찻장</h1>

      <CoffeeAlertBanner alert={alert} />

      {error && (
        <div className="bg-semantic-error-soft text-semantic-error p-3 rounded-md text-sm mb-4 border border-semantic-error/20">
          오류가 발생했습니다: {error}
        </div>
      )}

      {!error && items.length === 0 && addButton && <div className="flex justify-end">{addButton}</div>}

      {!error && items.length === 0 && (
        <EmptyState
          title="찻장이 비어 있습니다"
          hint={
            canEdit
              ? "위의 '항목 추가'로 동아리방의 차·커피를 넣어 보세요."
              : "집행부가 동아리방의 차·커피를 넣으면 여기에 보입니다."
          }
          className="rounded-lg border border-card-border bg-canvas"
        />
      )}

      {items.length > 0 && (
        <PantryToolbar
          counts={pantryCounts(items)}
          kind={kind}
          onKind={setKind}
          query={query}
          onQuery={setQuery}
          lowOnly={lowOnly}
          onLowOnly={setLowOnly}
          actions={
            <>
              <ViewToggle view={view} onView={pickView} />
              {addButton}
            </>
          }
        />
      )}

      {items.length > 0 && shown.length === 0 && (
        <p className="rounded-xl border border-dashed border-hairline-strong px-5 py-8 text-center text-body-sm text-taupe">
          맞는 항목이 없습니다.
        </p>
      )}

      {/* Phone cards below md, the table from md up — chosen by CSS, so the first
          paint is already right (the old JS width check flashed the table).
          md 미만은 카드, md 이상은 표. CSS로 고르므로 첫 화면부터 맞다 (예전 JS
          너비 확인은 잠깐 표가 보였다). */}
      <PantryItemDialog open={adding} item={null} onClose={() => setAdding(false)} onSave={addItem} />

      {view === "shelf" && shown.length > 0 && (
        <PantryShelf items={shown} canEdit={canEdit} onUpdate={updateItem} onAdd={addItem} onDelete={deleteItem} />
      )}

      {view === "list" && (
      <>
      <div className="md:hidden">
        <PantryCardList
          items={shown}
          sort={sort}
          order={order}
          onSortChange={handleSortChange}
          onUpdate={updateItem}
          onDelete={deleteItem}
          canEdit={canEdit}
        />
      </div>
      <div className="hidden md:block">
        <PantryTable
          items={shown}
          sort={sort}
          order={order}
          onSortChange={handleSortChange}
          onUpdate={updateItem}
          onDelete={deleteItem}
          canEdit={canEdit}
        />
      </div>
      </>
      )}
    </div>
  );
}

// [ 찻장 보기 | 목록 보기 ]; icons only on phones, the names stay for screen readers.
// [ 찻장 보기 | 목록 보기 ]. 휴대폰에서는 아이콘만, 이름은 화면 읽기용으로 남는다.
function ViewToggle({ view, onView }: { view: PantryView; onView: (view: PantryView) => void }) {
  const options = [
    { value: "shelf" as const, label: "찻장 보기", icon: LayoutGrid },
    { value: "list" as const, label: "목록 보기", icon: List },
  ];
  return (
    <div role="group" aria-label="보기 방식" className="flex shrink-0 rounded-lg border border-hairline bg-canvas p-0.5">
      {options.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          aria-label={label}
          onClick={() => onView(value)}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-body-sm whitespace-nowrap transition-colors",
            view === value ? "bg-primary text-primary-foreground" : "text-mocha hover:text-ink",
          )}
        >
          <Icon aria-hidden className="size-4" />
          <span className="hidden sm:inline">{label.replace(" 보기", "")}</span>
        </button>
      ))}
    </div>
  );
}
