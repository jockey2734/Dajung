import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn(), useSession: () => ({ update: vi.fn() }) }));

const { PasswordCard } = await import("@/components/me/password-card");

afterEach(cleanup);

describe("PasswordCard (운하 2026-12-13)", () => {
  it("starts as one closed row and opens the existing form", async () => {
    const user = userEvent.setup();
    render(<PasswordCard />);
    // The form's own submit button shares the name, so find the toggle by its state.
    // 폼의 제출 버튼도 이름이 같아 상태로 토글을 찾는다.
    const toggle = screen.getByRole("button", { name: "비밀번호 변경", expanded: false });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(panel).toHaveAttribute("inert");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveAttribute("inert");
    expect(panel?.querySelectorAll("input[type=password]")).toHaveLength(3);
  });
  // A footer row of the 내 정보 sheet (운하 improve.md, 2026-12-15).
  // 내 정보 시트의 아래 줄 (운하 improve.md, 2026-12-15).
  it("is a plain sheet row whose open form keeps a balanced width", async () => {
    const user = userEvent.setup();
    render(<PasswordCard />);
    const section = screen.getByRole("region", { name: "비밀번호" });
    expect(section).not.toHaveClass("border");
    await user.click(screen.getByRole("button", { name: "비밀번호 변경", expanded: false }));
    const panel = document.querySelector("[data-password-panel]");
    expect(panel?.firstElementChild).toHaveClass("max-w-md");
    expect(screen.getByLabelText("현재 비밀번호")).toBeInTheDocument();
  });
});
