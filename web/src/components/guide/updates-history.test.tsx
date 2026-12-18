import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { UpdatesHistory } from "./updates-history";
import { RELEASES } from "@/lib/updates";

afterEach(() => {
  cleanup();
});

// Full service history page (운하 brief, 2026-12-18).
// 전체 서비스 기록 페이지 (운하 브리프, 2026-12-18).
describe("UpdatesHistory", () => {
  it("lists every release with its version and dotted date", () => {
    render(<UpdatesHistory role="owner" />);
    const rows = [...document.querySelectorAll("[data-release]")];
    expect(rows.map((row) => row.getAttribute("data-release"))).toEqual(RELEASES.map((r) => r.version));
    expect(screen.getByRole("heading", { level: 1, name: "업데이트 기록" })).toBeInTheDocument();
    expect(document.querySelector('[data-release="1.0"] time')).toHaveTextContent("2026.12.09");
  });

  it("keeps the launch releases open and folds the pre-launch ones", () => {
    render(<UpdatesHistory role="member" />);
    const before = document.querySelector("[data-updates-before]") as HTMLDetailsElement;
    expect(before.tagName).toBe("DETAILS");
    expect(before.open).toBe(false);
    expect(before.querySelector('[data-release="0.1"]')).not.toBeNull();
    expect(before.querySelector('[data-release="1.0"]')).toBeNull();
  });

  it("shows a member no admin or owner lines", () => {
    render(<UpdatesHistory role="member" />);
    const hidden = RELEASES.flatMap((r) => r.items).filter((item) => item.audience && item.audience !== "all");
    expect(hidden.length).toBeGreaterThan(0);
    for (const item of hidden) expect(screen.queryByText(item.text)).toBeNull();
  });

  it("shows the owner every line, each with its kind tag", () => {
    render(<UpdatesHistory role="owner" />);
    const all = RELEASES.flatMap((r) => r.items);
    for (const item of all) expect(screen.getByText(item.text)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-kind]")).toHaveLength(all.length);
  });

  it("links back to 이용 안내", () => {
    render(<UpdatesHistory role="member" />);
    expect(screen.getByRole("link", { name: "이용 안내" })).toHaveAttribute("href", "/guide");
  });

  it("tells a member when a release only changed screens they cannot open", () => {
    render(<UpdatesHistory role="member" />);
    const staffOnly = RELEASES.find((r) => r.items.every((item) => item.audience && item.audience !== "all"));
    if (!staffOnly) return;
    expect(document.querySelector(`[data-release="${staffOnly.version}"]`)).toHaveTextContent(
      "이 계정에서 보이지 않는 부분만 바뀌었습니다.",
    );
  });
});
