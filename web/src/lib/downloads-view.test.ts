import { describe, expect, it } from "vitest";
import {
  childPath,
  crumbs,
  filterLog,
  folderOf,
  groupByDay,
  kstDayLabel,
  kstShortDay,
  kstTime,
  matchesName,
  shownTags,
} from "@/lib/downloads-view";
import type { DownloadLogEntry } from "@/types/admin";

// 관리 → 공유 파일 and 내려받기 기록 helpers (ADR-042, 운하 2026-12-25).
// 관리 → 공유 파일과 내려받기 기록 도우미 (ADR-042, 운하 2026-12-25).

function entry(id: string, createdAt: string, patch: Partial<DownloadLogEntry> = {}): DownloadLogEntry {
  return {
    id,
    created_at: createdAt,
    kind: "document",
    file_name: "테스트 자료.pdf",
    user_name: "테스트 집행부",
    user_email: "staff-test@example.com",
    user_role: "staff",
    ...patch,
  };
}

describe("picker tags", () => {
  it("speaks plain Korean, marks personal data, hides the picture-only tag, keeps unknown tags", () => {
    expect(shownTags(["PII-정제필요", "이미지-ingest제외", "중복사본", "새태그"])).toEqual([
      { raw: "PII-정제필요", label: "개인정보 정리 필요", attention: true },
      { raw: "중복사본", label: "중복 사본", attention: false },
      { raw: "새태그", label: "새태그", attention: false },
    ]);
    expect(shownTags([])).toEqual([]);
  });
});

describe("folder paths", () => {
  it("splits a folder into clickable crumbs from the top", () => {
    expect(crumbs("")).toEqual([{ label: "전체", path: "" }]);
    expect(crumbs("추가/로고")).toEqual([
      { label: "전체", path: "" },
      { label: "추가", path: "추가" },
      { label: "로고", path: "추가/로고" },
    ]);
  });

  it("joins and splits data-relative paths", () => {
    expect(childPath("", "추가")).toBe("추가");
    expect(childPath("추가", "로고")).toBe("추가/로고");
    expect(folderOf("추가/로고/다정 로고.png")).toBe("추가/로고");
    expect(folderOf("맨위.pdf")).toBe("");
  });

  it("finds names ignoring spaces and case", () => {
    expect(matchesName("다정 로고 PNG.png", "다정로고png")).toBe(true);
    expect(matchesName("행사 안내.pdf", "로고")).toBe(false);
    expect(matchesName("아무거나.pdf", "  ")).toBe(true);
  });
});

describe("Korean times and days", () => {
  it("shows Korean clock time whatever the device zone", () => {
    expect(kstTime("2026-12-25T11:31:00Z")).toBe("20:31");
    expect(kstTime("2026-12-25T15:05:00Z")).toBe("00:05");
  });

  it("adds the year only when it is not this year", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    expect(kstDayLabel("2026-12-25T11:31:00Z", now)).toBe("12월 25일 (금)");
    expect(kstDayLabel("2025-12-25T11:31:00Z", now)).toBe("2025년 12월 25일 (목)");
    expect(kstShortDay("2026-12-25T11:31:00Z", now)).toBe("12월 25일");
    expect(kstShortDay("2025-12-24T16:00:00Z", now)).toBe("2025년 12월 25일");
  });

  it("groups by the Korean day, so 00:01 KST starts the next day", () => {
    const now = new Date("2026-12-26T12:00:00Z");
    const days = groupByDay(
      [
        entry("c", "2026-12-25T15:01:00Z"),
        entry("b", "2026-12-25T14:59:00Z"),
        entry("a", "2026-12-25T01:00:00Z"),
      ],
      now,
    );
    expect(days.map((day) => [day.key, day.label, day.entries.map((e) => e.id)])).toEqual([
      ["2026-12-26", "12월 26일 (토)", ["c"]],
      ["2026-12-25", "12월 25일 (금)", ["b", "a"]],
    ]);
  });
});

describe("record search", () => {
  const entries = [
    entry("1", "2026-12-25T11:00:00Z", { user_name: "테스트 회장", user_email: "pres-test@example.com" }),
    entry("2", "2026-12-25T10:00:00Z", { kind: "shared", file_name: "지금 로고.png" }),
    entry("3", "2026-12-25T09:00:00Z"),
  ];

  it("matches a name, an email, a file name or a kind", () => {
    expect(filterLog(entries, "테스트회장").map((e) => e.id)).toEqual(["1"]);
    expect(filterLog(entries, "PRES-TEST").map((e) => e.id)).toEqual(["1"]);
    expect(filterLog(entries, "로고").map((e) => e.id)).toEqual(["2"]);
    expect(filterLog(entries, "공유 파일").map((e) => e.id)).toEqual(["2"]);
    expect(filterLog(entries, "")).toHaveLength(3);
  });
});
