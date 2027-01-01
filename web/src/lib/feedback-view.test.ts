import { describe, expect, it } from "vitest";
import { filesByName, fixLink, plainPreview, sourceRows, toCitations } from "@/lib/feedback-view";
import type { FeedbackCitationOut } from "@/types/admin-feedback";
import type { FileEntry } from "@/types/files";

const file = (patch: Partial<FileEntry>) =>
  ({ doc_id: "d", source_file: "x", doc_type: "md", semester: null, restricted: false, chunk_count: 1, ...patch }) as FileEntry;
const cite = (patch: Partial<FeedbackCitationOut>) =>
  ({
    kind: "doc",
    marker: null,
    source_file: null,
    locator: null,
    category: null,
    semester: null,
    snippet: null,
    title: null,
    url: null,
    ...patch,
  }) as FeedbackCitationOut;

describe("feedback view (2026-12-13)", () => {
  const files = filesByName([
    file({ doc_id: "n1", source_file: "녹차.md", curated: true }),
    file({ doc_id: "f1", source_file: "25-1 예산안.xlsx" }),
  ]);

  it("sends each source to the place it is fixed", () => {
    expect(fixLink("현재_정보.md", files)).toEqual({ href: "/info", text: "현재 정보 수정하기" });
    expect(fixLink("녹차.md", files)).toEqual({ href: "/files/notes/n1", text: "노트 수정하기" });
    expect(fixLink("25-1 예산안.xlsx", files).href).toBe(`/files?q=${encodeURIComponent("25-1 예산안.xlsx")}`);
    expect(fixLink("모르는.pdf", new Map()).text).toBe("자료에서 보기");
  });

  it("keeps markers, drops broken citations, and lists web ones last", () => {
    const citations = toCitations([
      cite({ marker: 4, source_file: "25-1 예산안.xlsx", locator: "sheet:시트1" }),
      cite({ kind: "web", title: "웹 문서", url: "https://example.org" }),
      cite({ marker: 1, source_file: "현재_정보.md" }),
      cite({ marker: null, source_file: "고아.md" }),
      cite({ kind: "web" }),
    ]);
    const rows = sourceRows(citations, files);
    expect(rows.map((r) => [r.label, r.name, r.detail])).toEqual([
      ["[1]", "현재 정보", null],
      ["[4]", "25-1 예산안.xlsx", "시트1 시트"],
      ["웹", "웹 문서", null],
    ]);
    expect(rows[2].fix).toEqual({ href: "https://example.org", text: "열기", external: true });
    expect(toCitations(undefined)).toEqual([]);
  });

  it("previews an answer without markdown marks", () => {
    const md = "### 운영진\n\n**회장**은 *한 명*입니다 [1].\n\n---\n- 집행부 [2][3]\n- `총무`";
    expect(plainPreview(md)).toBe("운영진 회장은 한 명입니다. · 집행부 · 총무");
  });
});
