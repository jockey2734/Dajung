import { describe, expect, it } from "vitest";
import { limitLabel, roleDefaults, usageLevel, usageText } from "@/lib/quota-view";
import type { QuotaOverviewOut, QuotaUserOut } from "@/types/admin";

const user = (patch: Partial<QuotaUserOut>) =>
  ({ used_today: 0, limit: 5, source: "role", ...patch }) as QuotaUserOut;

describe("quota view (2026-12-13)", () => {
  it("colours use by share of the cap", () => {
    expect(usageLevel(3, null)).toBe("none");
    expect(usageLevel(3, 5)).toBe("ok");
    expect(usageLevel(4, 5)).toBe("warn");
    expect(usageLevel(5, 5)).toBe("full");
    expect(usageLevel(7, 5)).toBe("full");
  });

  it("spells out use and where the limit comes from", () => {
    expect(usageText(user({ used_today: 2 }))).toBe("2 / 5");
    expect(usageText(user({ limit: null, source: "unlimited" }))).toBe("0 / 무제한");
    expect(limitLabel(user({}))).toBe("역할 기본 (5회)");
    expect(limitLabel(user({ limit: null }))).toBe("역할 기본 (무제한)");
    expect(limitLabel(user({ source: "custom", limit: 50 }))).toBe("개별 설정 (50회)");
    expect(limitLabel(user({ source: "unlimited", limit: null }))).toBe("무제한");
    expect(limitLabel(user({ source: "global_off", limit: null }))).toBe("전체 해제");
  });

  it("lists role defaults, joining president and owner when they match", () => {
    const overview = { role_limits: { owner: null, president: null, staff: 20, member: 5 } } as QuotaOverviewOut;
    expect(roleDefaults(overview)).toEqual([
      { label: "일반 부원", value: "5회" },
      { label: "집행부", value: "20회" },
      { label: "회장·운영자", value: "무제한" },
    ]);
    expect(roleDefaults({} as QuotaOverviewOut)).toEqual([]);
  });
});
