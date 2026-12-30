import { describe, expect, it } from "vitest";
import { activeAccounts, downParts, questionsToday, recentDown } from "@/lib/admin-pulse";
import type { AdminUserOut, QuotaOverviewOut } from "@/types/admin";
import type { FeedbackItemOut } from "@/types/admin-feedback";

const user = (status: AdminUserOut["status"]) => ({ status }) as AdminUserOut;
const rated = (iso: string) => ({ rated_at: iso }) as FeedbackItemOut;
const now = new Date("2026-12-13T12:00:00Z");

describe("admin pulse (2026-12-13)", () => {
  it("counts active accounts only", () => {
    expect(activeAccounts([user("active"), user("suspended"), user("active")])).toBe(2);
  });

  it("sums today's questions over everyone", () => {
    const quota = { users: [{ used_today: 3 }, { used_today: 0 }, { used_today: 4 }] } as QuotaOverviewOut;
    expect(questionsToday(quota)).toBe(7);
  });

  it("counts 👎 in the last 7 days and flags when there may be more", () => {
    const items = [rated("2026-12-12T00:00:00Z"), rated("2026-12-07T00:00:00Z"), rated("2026-11-30T00:00:00Z")];
    expect(recentDown(items, 3, now)).toEqual({ count: 2, capped: false });
    const recent = [rated("2026-12-12T00:00:00Z"), rated("2026-12-11T00:00:00Z")];
    expect(recentDown(recent, 9, now)).toEqual({ count: 2, capped: true });
    expect(recentDown(recent, 2, now)).toEqual({ count: 2, capped: false });
  });

  it("names the parts that are down", () => {
    expect(downParts({ status: "ok", db: "ok", qdrant: "ok", local_llm: "ok" })).toEqual([]);
    expect(downParts({ status: "degraded", db: "ok", qdrant: "down", local_llm: "down" })).toEqual([
      "검색 색인",
      "로컬 모델",
    ]);
  });
});
