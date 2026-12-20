import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import type { DocCitation } from "@/lib/chat-types";

afterEach(cleanup);

const TABLE = `| 구분 | 직책 | 성명 | 참고 |
| --- | --- | --- | ---: |
| 회장단 | 회장 | 이름1 | [1] |
| 기획부 | 부장 | 이름2 | [2] |`;

const CITATION: DocCitation = {
  kind: "doc",
  marker: 1,
  source_file: "명단.md",
  locator: "표",
  category: "운영",
  semester: "2026-2",
  snippet: "역할 예시",
};

describe("AnswerMarkdown GFM tables", () => {
  it("renders a newline GFM table as a table with its header and rows", () => {
    render(<AnswerMarkdown content={TABLE} citations={[]} />);

    const table = screen.getByRole("table");
    expect(table.closest(".markdown-table")).not.toBeNull();
    expect(screen.getAllByRole("columnheader")).toHaveLength(4);
    expect(screen.getByRole("columnheader", { name: "직책" })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("이름2")).toBeInTheDocument();
  });

  it("keeps a citation badge inside a table cell", () => {
    render(<AnswerMarkdown content={TABLE} citations={[CITATION]} />);

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "[1]" })).toHaveLength(1);
  });

  it("does not strike through a range written with single tildes", () => {
    const { container } = render(
      <AnswerMarkdown content="80~90도에서 2~3분 우립니다." citations={[]} />,
    );

    expect(container.querySelector("del")).toBeNull();
    expect(container.textContent).toContain("80~90도에서 2~3분");
  });

  it("still renders double tilde as strikethrough", () => {
    const { container } = render(
      <AnswerMarkdown content="~~취소~~ 글" citations={[]} />,
    );

    expect(container.querySelector("del")).toHaveTextContent("취소");
  });

  it("does not turn a one-line pipe text into a table", () => {
    render(<AnswerMarkdown content="a | b | c" citations={[]} />);

    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
