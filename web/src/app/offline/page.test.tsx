import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import OfflinePage from "./page";

// Offline page: a cup icon, not an emoji (운하 2026-12-18).
// 오프라인 페이지: 이모지가 아닌 컵 아이콘 (운하 2026-12-18).
describe("OfflinePage", () => {
  it("draws an icon instead of the tea emoji and keeps the retry link", () => {
    const { container } = render(<OfflinePage />);
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(container.querySelector("svg[aria-hidden]")).not.toBeNull();
    expect(screen.getByRole("link", { name: "다시 시도" })).toHaveAttribute("href", "/");
  });
});
