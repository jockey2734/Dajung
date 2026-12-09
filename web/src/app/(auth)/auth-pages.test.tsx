import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/components/auth/login-form", () => ({ LoginForm: () => <form aria-label="로그인" /> }));
vi.mock("@/components/auth/signup-form", () => ({ SignupForm: () => <form aria-label="가입" /> }));

const { default: LoginPage } = await import("./login/page");
const { default: SignupPage } = await import("./signup/page");

afterEach(() => {
  cleanup();
});

describe.each([
  ["login", LoginPage],
  ["signup", SignupPage],
])("%s page header", (_name, Page) => {
  it("shows the large mascot above the Korean title, with no emoji", () => {
    const { container } = render(<Page />);
    const mascot = screen.getByAltText("다정 마스코트");
    expect(mascot.getAttribute("src")).toBe("/icons/mascot-512.png");
    const title = screen.getByRole("heading", { level: 1, name: "다정 AI" });
    expect(mascot.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent).not.toContain("🍵");
  });
});
