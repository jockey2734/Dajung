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

// Plain CommonMark leaves ** as raw asterisks when a symbol or bracket inside meets a
// Korean particle outside (live answer, 2026-12-24).
// 안쪽 끝이 기호·괄호이고 바깥이 한국어 조사이면 기본 CommonMark는 **를 별표 그대로 둔다
// (라이브 답변, 2026-12-24).
describe("AnswerMarkdown bold next to Korean", () => {
  it("bolds the live answer that showed raw asterisks", () => {
    const { container } = render(
      <AnswerMarkdown content="**50~70℃**를 권장합니다" citations={[]} />,
    );

    expect(container.querySelector("strong")).toHaveTextContent(/^50~70℃$/);
    expect(container.textContent).toBe("50~70℃를 권장합니다");
    expect(container.textContent).not.toContain("*");
  });

  it.each([
    ["**녹차**는 좋아요", "녹차"],
    ["**80℃**의 물", "80℃"],
    ["**(우전)**을 마셔요", "(우전)"],
    ['값은**"녹차"**입니다', '"녹차"'],
  ])("bolds %s", (content, bold) => {
    const { container } = render(<AnswerMarkdown content={content} citations={[]} />);

    expect(container.querySelector("strong")?.textContent).toBe(bold);
    expect(container.textContent).not.toContain("*");
  });

  it("keeps a citation badge inside bold before a particle", () => {
    const { container } = render(
      <AnswerMarkdown content="**녹차[1]**는 테스트예요." citations={[CITATION]} />,
    );

    const strong = container.querySelector("strong");
    expect(strong).toHaveTextContent("녹차");
    expect(strong?.querySelector("button")).toHaveTextContent("[1]");
    expect(container.textContent).not.toContain("*");
  });

  it("does not strike through between two ranges in one paragraph", () => {
    const content = "50~70℃로 우리고, 중국 녹차는 80~85℃가 좋아요";
    const { container } = render(<AnswerMarkdown content={content} citations={[]} />);

    expect(container.querySelector("del")).toBeNull();
    expect(container.textContent).toBe(content);
  });

  it("strikes through double tilde before a particle", () => {
    const { container } = render(<AnswerMarkdown content="~~(취소)~~를 봐요" citations={[]} />);

    expect(container.querySelector("del")?.textContent).toBe("(취소)");
    expect(container.textContent).not.toContain("~");
  });

  it("leaves lists, links, code and citation badges as before", () => {
    const content = [
      "테스트 답변이에요 [1].",
      "",
      "- 물은 **뜨겁게** 부어요 [1]",
      "- 시간은 `2~3분`",
      "- a *b* c **d** e",
      "",
      "[테스트](https://example.com) https://example.com",
    ].join("\n");
    const { container } = render(<AnswerMarkdown content={content} citations={[CITATION]} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: "[1]" })).toHaveLength(2);
    expect(container.querySelector("code")).toHaveTextContent("2~3분");
    expect(container.querySelector("em")).toHaveTextContent(/^b$/);
    expect([...container.querySelectorAll("strong")].map((s) => s.textContent)).toEqual(["뜨겁게", "d"]);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://example.com", "https://example.com"]);
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "테스트" })).toBeInTheDocument();
    expect(container.textContent).not.toContain("*");
  });
});
