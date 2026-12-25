import { describe, expect, it } from "vitest";
import {
  extLabel,
  formatBytes,
  originalDownloadUrl,
  periodLabel,
  sharedFileUrl,
  splitExt,
  UNKNOWN_YEAR,
  fileFormat,
  filterFiles,
  sortFiles,
  typeCounts,
  yearOf,
  yearOptions,
} from "@/lib/files-view";
import type { FileEntry } from "@/types/files";

const file = (source_file: string, doc_type: string, semester: string | null, chunk_count = 1): FileEntry => ({
  doc_id: source_file,
  source_file,
  doc_type,
  semester,
  restricted: false,
  chunk_count,
});

const files = [
  file("가상 예산안.xlsx", "budget", "2025-1", 3),
  file("가상 인수인계.docx", "handover", "2025-2", 9),
  file("녹차 노트.md", "tea_knowledge", null, 2),
  file("옛 회의록.pdf", "minutes", "2019", 5),
  file("가상 예산 추가.xlsx", "budget", "2024", 1),
];

describe("fileFormat and yearOf", () => {
  it("maps extensions to formats", () => {
    expect(["a.pdf", "b.DOCX", "c.hwp", "d.xlsx", "e.pptx", "f.md", "g.txt", "h.zip"].map(fileFormat)).toEqual([
      "pdf",
      "word",
      "word",
      "sheet",
      "slides",
      "note",
      "text",
      "other",
    ]);
  });

  it("reads the year of a semester", () => {
    expect([yearOf("2025-1"), yearOf("2019"), yearOf(null), yearOf("미상")]).toEqual(["2025", "2019", null, null]);
  });
});

describe("filterFiles", () => {
  it("filters by type, year and name (spaces and case ignored)", () => {
    const names = (f: FileEntry[]) => f.map((x) => x.source_file);
    expect(names(filterFiles(files, { type: "budget", year: "all", query: "" }))).toEqual([
      "가상 예산안.xlsx",
      "가상 예산 추가.xlsx",
    ]);
    expect(names(filterFiles(files, { type: "all", year: "2025", query: "" }))).toHaveLength(2);
    expect(names(filterFiles(files, { type: "all", year: UNKNOWN_YEAR, query: "" }))).toEqual(["녹차 노트.md"]);
    expect(names(filterFiles(files, { type: "all", year: "all", query: "예산추가" }))).toEqual(["가상 예산 추가.xlsx"]);
  });
});

describe("sortFiles", () => {
  it("puts the newest semester first and unknown last", () => {
    expect(sortFiles(files, "semester").map((f) => f.semester)).toEqual(["2025-2", "2025-1", "2024", "2019", null]);
  });

  it("puts the most AI pieces first", () => {
    expect(sortFiles(files, "chunks").map((f) => f.chunk_count)).toEqual([9, 5, 3, 2, 1]);
  });
});

describe("typeCounts and yearOptions", () => {
  it("counts types, most first", () => {
    expect(typeCounts(files)[0]).toEqual({ type: "budget", count: 2 });
    expect(typeCounts(files)).toHaveLength(4);
  });

  it("lists years newest first with unknown last", () => {
    expect(yearOptions(files)).toEqual(["2025", "2024", "2019", UNKNOWN_YEAR]);
  });

  it("keeps only restricted files with the 🔒 제한 pill (2026-12-13)", () => {
    const locked = { ...file("잠긴 명단.xlsx", "admin_doc", "2025-1"), restricted: true };
    const all = [...files, locked];
    const base = { type: "all", year: "all", query: "" };
    expect(filterFiles(all, { ...base, restrictedOnly: true }).map((f) => f.source_file)).toEqual(["잠긴 명단.xlsx"]);
    expect(filterFiles(all, base)).toHaveLength(all.length);
    expect(filterFiles(all, { ...base, type: "budget", restrictedOnly: true })).toEqual([]);
  });
});

describe("periodLabel", () => {
  it("reads a semester, a bare year, or nothing (운하 2026-12-15)", () => {
    expect(periodLabel("2020-1")).toBe("2020년 1학기");
    expect(periodLabel("2019")).toBe("2019년");
    expect(periodLabel(null)).toBeNull();
    expect(periodLabel("")).toBeNull();
  });
});

describe("splitExt", () => {
  it("separates the extension, keeping .hwp.txt together", () => {
    expect(splitExt("활동/공지.docx")).toEqual(["활동/공지", ".docx"]);
    expect(splitExt("총회 자료.hwp.txt")).toEqual(["총회 자료", ".hwp.txt"]);
    expect(splitExt("v1.2 예산.xlsx")).toEqual(["v1.2 예산", ".xlsx"]);
    expect(splitExt("README")).toEqual(["README", ""]);
    expect(splitExt(".env")).toEqual([".env", ""]);
  });
});

// Download labels and addresses (ADR-042, 운하 2026-12-25).
// 내려받기 표시와 주소 (ADR-042, 운하 2026-12-25).
describe("download helpers", () => {
  it("knows pictures, which only shared files have", () => {
    expect(["로고.PNG", "a.jpeg", "b.webp", "c.gif"].map(fileFormat)).toEqual(["image", "image", "image", "image"]);
  });

  it("labels the extension in capitals", () => {
    expect(extLabel("부스 안내.pdf")).toBe("PDF");
    expect(extLabel("공지.hwp.txt")).toBe("TXT");
    expect(extLabel("확장자없음")).toBe("");
    expect(extLabel(".hidden")).toBe("");
  });

  it("formats sizes people can read, never 1024KB", () => {
    expect(formatBytes(820)).toBe("820B");
    expect(formatBytes(1100)).toBe("1KB");
    expect(formatBytes(34_816)).toBe("34KB");
    expect(formatBytes(1_048_000)).toBe("1MB");
    expect(formatBytes(1_258_291)).toBe("1.2MB");
    expect(formatBytes(72_351_744)).toBe("69MB");
  });

  it("builds the BFF addresses with encoded ids", () => {
    expect(originalDownloadUrl("a b/c")).toBe("/api/files/a%20b%2Fc/download");
    expect(sharedFileUrl("s-1", "thumbnail")).toBe("/api/shared-files/s-1/thumbnail");
  });
});
