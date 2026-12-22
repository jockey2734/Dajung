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

  // Tea depth scene (운하 brief, 2026-12-23): decorative layers behind the card, never inside it.
  // 찻자리 깊이 장면 (운하 브리프, 2026-12-23): 카드 안이 아니라 뒤에 깔리는 꾸밈 층.
  it("lays the tea depth scene behind the card, hidden from screen readers", () => {
    const { container } = render(<Page />);
    const scene = container.querySelector("[data-tea-scene]");
    expect(scene).toHaveAttribute("aria-hidden");
    expect(container.querySelector("main")?.contains(scene)).toBe(false);
    // Phones keep only the glow: the card fills the screen there.
    // 휴대폰은 금빛만: 카드가 화면을 채운다.
    expect(scene).toHaveClass("hidden", "md:block");
  });

  it("puts the mascot in a medallion inside one card, with the club line from our records", () => {
    const { container } = render(<Page />);
    // The subtitle follows the persona and club basics (커피·차), 운하 2026-12-13.
    // 부제는 페르소나·동아리 기본 정보(커피·차)를 따른다, 운하 2026-12-13.
    expect(screen.getByText("성균관대학교 커피·차 동아리 다정 전용 AI")).toBeInTheDocument();
    const card = container.querySelector("main");
    expect(card?.querySelector("[data-mascot-medallion] img")).not.toBeNull();
    expect(card?.querySelector("form")).not.toBeNull();
  });

  // Dark mode (운하 brief, 2026-12-16): the page, card and medallion read through tokens
  // with a dark value, so no fixed light hex is left to glare on walnut.
  // 다크 모드 (운하 브리프, 2026-12-16): 바탕·카드·메달이 어둠 값을 가진 토큰을 쓴다.
  it("paints the page and card with dark-aware tokens, no raw light hex", () => {
    const { container } = render(<Page />);
    const card = container.querySelector("main") as HTMLElement;
    expect(card.className).toContain("bg-auth-card");
    expect((container.firstElementChild as HTMLElement).className).toContain("bg-room");
    expect(container.innerHTML).not.toMatch(/bg-\[#|text-\[#|bg-white|text-black/);
  });
});

describe("login page footer", () => {
  it("keeps every notice line, centred under the card", () => {
    render(<LoginPage />);
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveClass("text-center");
    expect(footer.querySelectorAll("p")).toHaveLength(5);
    expect(footer).toHaveTextContent("All rights reserved.");
    expect(footer).toHaveTextContent("jockey2734@naver.com");
    expect(footer).toHaveTextContent("다정 정식 등록 구성원이 아닌 자의 이용은 일절 허용되지 않습니다.");
  });
});
