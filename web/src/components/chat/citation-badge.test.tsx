import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CitationBadge } from "./citation-badge";
import type { DocCitation } from "@/lib/chat-types";

const CITATION: DocCitation = {
  kind: "doc",
  marker: 1,
  source_file: "도구/다구_목록.md",
  locator: "p.2",
  category: "tea_knowledge",
  semester: "2025-2",
  snippet: "개완 4개와 숙우 2개",
} as DocCitation;

afterEach(cleanup);

// Touch has no hover, so a tap must open the source card (2026-12-09 mobile layout).
// 터치엔 hover가 없어 탭으로 근거 카드가 열려야 한다 (2026-12-09 모바일 배치).
describe("CitationBadge", () => {
  it("opens the source card on a touch tap", async () => {
    render(<CitationBadge citation={CITATION} />);
    expect(screen.queryByText("개완 4개와 숙우 2개")).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    expect(await screen.findByText("개완 4개와 숙우 2개")).toBeInTheDocument();
  });

  it("does not open on a mouse press (hover handles the mouse)", () => {
    render(<CitationBadge citation={CITATION} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "mouse" });
    expect(screen.queryByText("개완 4개와 숙우 2개")).not.toBeInTheDocument();
  });

  it("shows an old Markdown snippet as plain text and hides the sec locator", async () => {
    // Saved before plain snippets (운하 2026-12-13): raw table text, locator "sec".
    // 일반 글 미리보기 전에 저장된 답 (운하 2026-12-13): 표 원문, 위치 "sec".
    const old = {
      ...CITATION,
      source_file: "동아리 성격과 매체 소개.docx",
      category: "행정/재등록",
      locator: "sec",
      semester: "2020",
      snippet: "|  |\n| --- |\n| 동아리 성격과 매체 소개 |\n| ‘다정’은 커피 차 동아리입니다. |",
    } as DocCitation;
    render(<CitationBadge citation={old} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    expect(await screen.findByText("‘다정’은 커피 차 동아리입니다.")).toBeInTheDocument();
    expect(screen.getByText("행정/재등록 · 2020")).toBeInTheDocument();
    expect(screen.queryByText(/\|/)).not.toBeInTheDocument();
  });
});
