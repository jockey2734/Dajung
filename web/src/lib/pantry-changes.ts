import { PANTRY_SKINS } from "@/lib/pantry-skins";
import { KIND_LABELS } from "@/lib/pantry-view";
import type { PantryChangeOut, PantryKind } from "@/types/pantry";

// Plain Korean for one 찻장 history row (운하 2026-12-18): "잔량 75% → 25%", "수량 2 → 1".
// 찻장 기록 한 줄을 쉬운 말로 (운하 2026-12-18): "잔량 75% → 25%", "수량 2 → 1".

const FIELD_ORDER = ["name", "kind", "remaining_pct", "quantity", "capacity_g", "note", "skin"] as const;
type Field = (typeof FIELD_ORDER)[number];

const FIELD_LABELS: Record<Field, string> = {
  name: "이름",
  kind: "종류",
  remaining_pct: "잔량",
  quantity: "수량",
  capacity_g: "개당 용량",
  note: "메모",
  skin: "용기",
};

function show(field: Field, value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return field === "skin" ? "기본" : "없음";
  }
  switch (field) {
    case "kind":
      return KIND_LABELS[value as PantryKind] ?? String(value);
    case "remaining_pct":
      return `${String(value)}%`;
    case "capacity_g":
      return `${String(value)}g`;
    case "skin":
      return PANTRY_SKINS.find((skin) => skin.id === value)?.labelKo ?? String(value);
    default:
      return String(value);
  }
}

export function describeChange(change: PantryChangeOut): string[] {
  const fields = FIELD_ORDER.filter((field) => field in change.changes);
  if (change.action === "create") {
    // A new item: its starting amounts, not every empty field.
    // 새 항목: 시작 양만 적고 빈 필드는 적지 않는다.
    return [
      "새로 추가",
      ...fields
        .filter((field) => field === "remaining_pct" || field === "quantity")
        .map((field) => `${FIELD_LABELS[field]} ${show(field, change.changes[field][1])}`),
    ];
  }
  if (change.action === "delete") return ["삭제"];
  return fields.map((field) => {
    // A note can be long; say that it changed rather than quoting it.
    // 메모는 길 수 있어 내용 대신 바뀌었다고만 적는다.
    if (field === "note") return "메모 바꿈";
    const [before, after] = change.changes[field];
    return `${FIELD_LABELS[field]} ${show(field, before)} → ${show(field, after)}`;
  });
}
