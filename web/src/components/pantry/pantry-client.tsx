"use client";

import { useState } from "react";
import { Coffee } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/shell/empty-state";
import { usePantry } from "@/lib/use-pantry";
import { CoffeeAlertBanner } from "./coffee-alert-banner";
import { PantryTable } from "./pantry-table";
import { PantryCardList } from "./pantry-card-list";
import { PantryToolbar } from "./pantry-toolbar";
import { filterPantry, pantryCounts, type KindFilter } from "@/lib/pantry-view";

// canEdit: executives, or a member given the 찻장 편집 switch (ADR-034). The API
// enforces the same rule; this only hides controls that would get a 403.
// canEdit: 집행부, 또는 찻장 편집 스위치를 받은 일반 부원 (ADR-034). API가 같은
// 규칙을 지키고, 여기서는 403을 받을 버튼만 숨긴다.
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
  const shown = filterPantry(items, kind, query);

  const handleSortChange = (field: "updated_at" | "name" | "remaining_pct") => {
    if (sort === field) {
      setOrder(order === "asc" ? "desc" : "asc");
    } else {
      setSort(field);
      setOrder("desc");
    }
  };

  if (loading && items.length === 0) {
    return <div className="p-8 text-center text-taupe">로딩 중...</div>;
  }

  return (
    <div className="flex flex-col gap-4 w-full max-w-5xl mx-auto p-4 sm:p-6 pb-20">
      <PageHeader icon={Coffee} title="다정 찻장">
        <p>동아리방 차·커피 재고</p>
      </PageHeader>

      <CoffeeAlertBanner alert={alert} />

      {error && (
        <div className="bg-semantic-error-soft text-semantic-error p-3 rounded-md text-sm mb-4 border border-semantic-error/20">
          오류가 발생했습니다: {error}
        </div>
      )}

      {!error && items.length === 0 && (
        <EmptyState
          title="찻장이 비어 있습니다"
          hint={
            canEdit
              ? "아래 '항목 추가'로 동아리방의 차·커피를 넣어 보세요."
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
      <div className="md:hidden">
        <PantryCardList
          items={shown}
          sort={sort}
          order={order}
          onSortChange={handleSortChange}
          onUpdate={updateItem}
          onDelete={deleteItem}
          onAdd={addItem}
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
          onAdd={addItem}
          canEdit={canEdit}
        />
      </div>
    </div>
  );
}
