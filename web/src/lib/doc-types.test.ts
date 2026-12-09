import { describe, expect, it } from "vitest";
import { docTypeLabel } from "./doc-types";

describe("docTypeLabel", () => {
  // Every doc_type the ingest writes has a Korean name (live index, 2026-12-10).
  // ingest가 쓰는 doc_type마다 한국어 이름이 있다 (라이브 색인, 2026-12-10).
  it.each([
    ["admin_doc", "행정 서류"],
    ["minutes", "회의록"],
    ["operation_rule", "운영 규칙"],
    ["checklist", "체크리스트"],
    ["tea_knowledge", "차 지식"],
  ])("names %s", (value, label) => {
    expect(docTypeLabel(value)).toBe(label);
  });

  it("shows an unknown type as is", () => {
    expect(docTypeLabel("new_type")).toBe("new_type");
  });
});
