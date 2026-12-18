import { describe, expect, it } from "vitest";

import { diffLines, diffSections, foldUnchanged, hasChanges } from "@/lib/line-diff";

const types = (before: string, after: string) => diffLines(before, after).map((l) => `${l.type}:${l.text}`);

// Version compare for 정보 and 정리 노트 (운하 brief, 2026-12-18).
// 정보·정리 노트 판 비교 (운하 브리프, 2026-12-18).
describe("diffLines", () => {
  it("marks nothing when the texts match", () => {
    const lines = diffLines("a\nb", "a\nb");
    expect(hasChanges(lines)).toBe(false);
    expect(lines).toHaveLength(2);
  });

  it("finds an added, a removed and a changed line", () => {
    expect(types("회비\n학기 3만 원\n끝", "회비\n학기 4만 원\n끝\n새 줄")).toEqual([
      "same:회비",
      "del:학기 3만 원",
      "add:학기 4만 원",
      "same:끝",
      "add:새 줄",
    ]);
  });

  it("keeps the common lines between changes", () => {
    expect(types("a\nx\nb\ny\nc", "a\nb\nc")).toEqual(["same:a", "del:x", "same:b", "del:y", "same:c"]);
  });

  it("handles empty texts and CRLF", () => {
    expect(types("", "a")).toEqual(["add:a"]);
    expect(types("a", "")).toEqual(["del:a"]);
    expect(types("a\r\nb", "a\nb")).toEqual(["same:a", "same:b"]);
  });

  it("falls back to remove-all, add-all for huge texts", () => {
    const big = (tag: string) => Array.from({ length: 2000 }, (_, i) => `${tag}${i}`).join("\n");
    const lines = diffLines(big("a"), big("b"));
    expect(lines.filter((l) => l.type === "del")).toHaveLength(2000);
    expect(lines.filter((l) => l.type === "add")).toHaveLength(2000);
  });
});

describe("foldUnchanged", () => {
  it("folds long unchanged runs and keeps one line of context", () => {
    const lines = diffLines("1\n2\n3\n4\n5\n6\n7", "1\n2\n3\n4\n5\n6\n7!");
    const chunks = foldUnchanged(lines);
    expect(chunks.map((c) => c.kind)).toEqual(["fold", "lines"]);
    expect(chunks[0].lines.map((l) => l.text)).toEqual(["1", "2", "3", "4", "5"]);
    expect(chunks[1].lines.map((l) => l.text)).toEqual(["6", "7", "7!"]);
  });

  it("does not fold a single unchanged line", () => {
    const chunks = foldUnchanged(diffLines("a\nb\nc\nd", "a!\nb\nc\nd!"));
    expect(chunks.every((c) => c.kind === "lines")).toBe(true);
  });
});

describe("diffSections", () => {
  it("lists changed, added and removed sections and skips unchanged ones", () => {
    const before = [
      { title: "회비", body: "3만 원" },
      { title: "플랫폼", body: "Teams" },
      { title: "옛 칸", body: "곧 지움" },
    ];
    const after = [
      { title: "회비", body: "4만 원" },
      { title: "플랫폼", body: "Teams" },
      { title: "새 칸", body: "처음" },
      { title: "빈 칸", body: "  " },
    ];
    expect(diffSections(before, after).map((s) => `${s.status}:${s.title}`)).toEqual([
      "changed:회비",
      "added:새 칸",
      "removed:옛 칸",
    ]);
  });

  it("shows a section moved unchanged under a new title as a rename", () => {
    const diffs = diffSections([{ title: "회비", body: "같은 글\n둘째 줄" }], [{ title: "추가 정보", body: "같은 글\n둘째 줄" }]);
    expect(diffs).toEqual([{ title: "추가 정보", status: "renamed", from: "회비", lines: [] }]);
  });

  it("pairs a moved section with small edits as a rename showing only the edits", () => {
    const body = "첫 줄\n둘째 줄\n셋째 줄";
    const [diff] = diffSections([{ title: "회비", body }], [{ title: "추가 정보", body: `### 회비\n${body}` }]);
    expect(diff.status).toBe("renamed");
    expect(diff.from).toBe("회비");
    expect(diff.lines.filter((l) => l.type !== "same").map((l) => `${l.type}:${l.text}`)).toEqual(["add:### 회비"]);
  });

  it("keeps unrelated sections as added and removed", () => {
    const diffs = diffSections([{ title: "가", body: "a\nb" }], [{ title: "나", body: "c\nd" }]);
    expect(diffs.map((d) => d.status)).toEqual(["added", "removed"]);
  });
});
