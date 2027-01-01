import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PageThemeScope, pageThemeFor } from "./page-theme";

const nav = vi.hoisted(() => ({ pathname: "/chat" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

afterEach(() => {
  cleanup();
});

describe("pageThemeFor", () => {
  it.each([
    ["/pantry", "pantry"],
    ["/files", "files"],
    ["/files/abc", "files"],
    ["/minutes", "minutes"],
    ["/minutes/abc", "minutes"],
    ["/info", "info"],
    ["/history", "history"],
    // The hall sits under /history but has its own dark theme.
    // 명예의 전당은 /history 아래지만 자기 어두운 테마가 있다.
    ["/history/hall-of-fame", "hall"],
    ["/activities", "activities"],
    ["/chat", undefined],
    ["/admin", undefined],
    // A look-alike prefix is not the page.
    // 접두어만 같은 주소는 그 페이지가 아니다.
    ["/filesx", undefined],
  ])("%s → %s", (pathname, theme) => {
    expect(pageThemeFor(pathname)).toBe(theme);
  });
});

describe("PageThemeScope", () => {
  it("marks its div and <body> with the page theme, so portalled dialogs follow", () => {
    nav.pathname = "/pantry";
    render(
      <PageThemeScope>
        <p>안</p>
      </PageThemeScope>,
    );
    expect(screen.getByText("안").parentElement).toHaveAttribute("data-page", "pantry");
    expect(document.body.dataset.page).toBe("pantry");
  });

  it("leaves chat unthemed and clears <body> on unmount", () => {
    nav.pathname = "/chat";
    const { unmount } = render(
      <PageThemeScope>
        <p>안</p>
      </PageThemeScope>,
    );
    expect(screen.getByText("안").parentElement).not.toHaveAttribute("data-page");
    expect(document.body.dataset.page).toBeUndefined();
    unmount();
    expect(document.body.dataset.page).toBeUndefined();
  });
});
