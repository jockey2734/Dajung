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
});
