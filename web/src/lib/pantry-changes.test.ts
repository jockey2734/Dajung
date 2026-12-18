import { describe, expect, it } from "vitest";

import { describeChange } from "@/lib/pantry-changes";
import type { PantryChangeOut } from "@/types/pantry";

const change = (action: PantryChangeOut["action"], changes: PantryChangeOut["changes"]): PantryChangeOut => ({
  id: "c1",
  action,
  changes,
  changed_by: { id: "u1", name: "테스트" },
  changed_at: "2026-12-18T05:00:00Z",
});

// 찻장 change history wording (운하 2026-12-18).
// 찻장 변경 기록 문구 (운하 2026-12-18).
describe("describeChange", () => {
  it("writes an update as old → new in a fixed field order", () => {
    expect(
      describeChange(change("update", { quantity: [2, 1], remaining_pct: [75, 25], kind: ["tea", "other"] })),
    ).toEqual(["종류 차 → 기타", "잔량 75% → 25%", "수량 2 → 1"]);
  });

  it("names skins and empty values, and does not quote notes", () => {
    expect(
      describeChange(change("update", { skin: [null, "puerh_cake"], capacity_g: [250, null], note: ["a", "b"] })),
    ).toEqual(["개당 용량 250g → 없음", "메모 바꿈", "용기 기본 → 운남 보이차 병차"]);
  });

  it("sums up a new item by its starting amounts", () => {
    expect(
      describeChange(change("create", { name: [null, "보이차"], remaining_pct: [null, 100], quantity: [null, 2] })),
    ).toEqual(["새로 추가", "잔량 100%", "수량 2"]);
  });
});
