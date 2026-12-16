import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { FormatIcon, TypePill } from "@/components/files/file-bits";

afterEach(cleanup);

// File chips and type pills use named tokens, so dark mode can swap them (운하 brief, 2026-12-16).
// 파일 칩과 종류 알약은 이름 붙은 토큰을 써서 다크 모드가 바꿀 수 있다 (운하 브리프, 2026-12-16).
describe("file-bits dark-ready colours", () => {
  it("paints each file-format chip with a chip token pair", () => {
    render(
      <>
        <FormatIcon name="a.pdf" />
        <FormatIcon name="b.docx" />
        <FormatIcon name="c.xlsx" />
        <FormatIcon name="d.pptx" />
        <FormatIcon name="e.md" />
      </>,
    );
    const chip = (label: string) => screen.getByTitle(label);
    expect(chip("PDF")).toHaveClass("bg-chip-rose", "text-chip-rose-ink");
    expect(chip("문서")).toHaveClass("bg-chip-blue", "text-chip-blue-ink");
    expect(chip("표")).toHaveClass("bg-chip-green", "text-chip-green-ink");
    expect(chip("발표 자료")).toHaveClass("bg-chip-amber", "text-chip-amber-ink");
    expect(chip("정리 노트")).toHaveClass("bg-chip-slate", "text-chip-slate-ink");
  });

  it("paints document-type pills with tokens and leaves no raw hex", () => {
    const types = ["budget", "handover", "admin_doc", "minutes", "meeting", "tea_knowledge", "coffee_knowledge", "operation_rule", "misc"];
    const { container } = render(
      <>
        {types.map((t) => (
          <TypePill key={t} docType={t} />
        ))}
      </>,
    );
    expect(screen.getByText("회의록")).toHaveClass("bg-chip-violet", "text-chip-violet-ink");
    expect(screen.getByText("운영 규칙")).toHaveClass("bg-chip-rose", "text-chip-rose-deep-ink");
    expect(screen.getByText("커피 지식")).toHaveClass("bg-chip-kraft", "text-espresso");
    for (const el of container.querySelectorAll("[class]")) {
      expect(el.getAttribute("class")).not.toMatch(/#[0-9A-Fa-f]{3,8}/);
    }
  });
});
