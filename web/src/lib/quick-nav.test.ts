import { describe, expect, it } from "vitest";
import { QUICK_NAV_PER_GROUP, filterQuick, matchesQuickQuery, quickPages } from "@/lib/quick-nav";

const PAGES = [
  { href: "/chat", label: "채팅" },
  { href: "/pantry", label: "찻장" },
  { href: "/files", label: "자료" },
  { href: "/activities", label: "활동" },
  { href: "/history", label: "연혁" },
];

describe("quickPages", () => {
  it("keeps only the pages a normal member can open, plus the guide pages", () => {
    const hrefs = quickPages("member", PAGES).map((page) => page.href);
    expect(hrefs).toEqual(["/chat", "/pantry", "/activities", "/history", "/guide", "/guide/updates"]);
    expect(hrefs).not.toContain("/files");
    expect(hrefs).not.toContain("/admin");
  });

  it("shows every page to 집행부 but no admin entry", () => {
    const hrefs = quickPages("staff", PAGES).map((page) => page.href);
    expect(hrefs).toContain("/files");
    expect(hrefs).not.toContain("/admin");
  });

  it("adds 관리자 for owner and president only", () => {
    expect(quickPages("owner", PAGES).map((page) => page.href)).toContain("/admin");
    expect(quickPages("president", PAGES).map((page) => page.href)).toContain("/admin");
  });

  it("lists 회의록 only when it is switched on, also for an unknown role", () => {
    const pages = [...PAGES, { href: "/minutes", label: "회의록" }];
    expect(quickPages("staff", pages, true).map((page) => page.href)).toContain("/minutes");
    expect(quickPages("staff", pages).map((page) => page.href)).not.toContain("/minutes");
    expect(quickPages(null, pages).map((page) => page.href)).not.toContain("/minutes");
  });

  it("keeps every page when the role is unknown (me lookup failed)", () => {
    const hrefs = quickPages(null, PAGES).map((page) => page.href);
    expect(hrefs).toEqual(["/chat", "/pantry", "/files", "/activities", "/history", "/guide", "/guide/updates"]);
  });
});

describe("matchesQuickQuery", () => {
  it("matches without case and trims the query", () => {
    expect(matchesQuickQuery("대홍포 50%", "  대홍 ")).toBe(true);
    expect(matchesQuickQuery("Golden Tips", "golden")).toBe(true);
    expect(matchesQuickQuery("대홍포", "홍차")).toBe(false);
  });

  it("keeps everything for an empty query", () => {
    expect(matchesQuickQuery("아무거나", "")).toBe(true);
    expect(matchesQuickQuery("아무거나", "   ")).toBe(true);
  });
});

describe("filterQuick", () => {
  it("applies the cap only when a limit is given", () => {
    const items = Array.from({ length: 7 }, (_, index) => ({ name: `대화 ${index + 1}` }));
    expect(filterQuick(items, "대화", (item) => item.name, QUICK_NAV_PER_GROUP)).toHaveLength(5);
    expect(filterQuick(items, "대화", (item) => item.name)).toHaveLength(7);
  });

  it("filters before counting the cap", () => {
    const items = [
      { name: "대홍포" },
      { name: "정산소종" },
      { name: "대홍포 2" },
    ];
    expect(filterQuick(items, "대홍", (item) => item.name, 1)).toEqual([{ name: "대홍포" }]);
  });
});
