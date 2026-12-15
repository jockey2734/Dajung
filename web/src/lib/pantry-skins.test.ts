import { describe, expect, it } from "vitest";

import { defaultSkin, PANTRY_SKINS, resolveItemSkin, tinColour } from "@/lib/pantry-skins";

describe("pantry skins (운하 brief, 2026-12-15)", () => {
  it("keeps today's look when no skin was picked", () => {
    expect(defaultSkin("coffee", "원두")).toBe("kraft_pouch");
    expect(defaultSkin("other", "꿀")).toBe("cork_jar");
    expect(defaultSkin("tea", "대홍포")).toBe("dahongpao_red");
    // Green tins become the jade skin, crimson ones the red skin.
    // 초록 깡통은 비취 스킨, 진홍 깡통은 적색 스킨.
    for (const name of ["녹차", "백차", "보이 숙차", "우롱"]) {
      expect(defaultSkin("tea", name)).toBe(tinColour(name) === "crimson" ? "dahongpao_red" : "longjing_jade");
    }
    expect(resolveItemSkin({ kind: "tea", name: "녹차", skin: null })).toBe(defaultSkin("tea", "녹차"));
    expect(resolveItemSkin({ kind: "coffee", name: "원두" })).toBe("kraft_pouch");
  });

  it("uses a picked skin, but not one that is not drawn yet", () => {
    expect(resolveItemSkin({ kind: "coffee", name: "원두", skin: "black_pouch" })).toBe("black_pouch");
    expect(resolveItemSkin({ kind: "other", name: "꿀", skin: "silver_needle_white" })).toBe("silver_needle_white");
    expect(PANTRY_SKINS.find((s) => s.id === "puerh_cake")?.ready).toBe(false);
    expect(resolveItemSkin({ kind: "coffee", name: "원두", skin: "puerh_cake" })).toBe("kraft_pouch");
  });

  it("names all seven skins in Korean", () => {
    expect(PANTRY_SKINS.map((s) => s.labelKo)).toEqual([
      "대홍포 적색 틴",
      "서호용정 비취 틴",
      "백호은침 백자 틴",
      "운남 보이차 병차",
      "크라프트 파우치",
      "블랙 파우치",
      "코르크 유리병",
    ]);
  });
});
