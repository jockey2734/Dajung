import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const getMeMock = vi.fn();
const redirectMock = vi.fn((to: string) => {
  throw new Error(`redirect ${to}`);
});

vi.mock("@/lib/server-me", () => ({ getMe: () => getMeMock() }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirectMock(to) }));

const { default: WelcomePage, metadata } = await import("./page");

afterEach(() => {
  cleanup();
  getMeMock.mockReset();
  redirectMock.mockClear();
});

describe("welcome page", () => {
  it("keeps search engines out", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it("shows the hero and the rooms this member can open", async () => {
    getMeMock.mockResolvedValue({ role: "member", must_change_password: false });
    render(await WelcomePage());
    expect(screen.getByRole("heading", { level: 1, name: "다정 AI" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "방 둘러보기" })).toBeInTheDocument();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/pantry");
    expect(hrefs).not.toContain("/files");
  });

  it("sends a forced password change to /password first", async () => {
    getMeMock.mockResolvedValue({ role: "member", must_change_password: true });
    await expect(WelcomePage()).rejects.toThrow("redirect /password");
  });
});
