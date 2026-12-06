import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const { PasswordChangeForm } = await import("@/components/auth/password-change-form");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockClear();
});

async function changePassword() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("현재 비밀번호"), "old-password");
  await user.type(screen.getByLabelText("새 비밀번호 (8자 이상)"), "new-password");
  await user.type(screen.getByLabelText("새 비밀번호 확인"), "new-password");
  await user.click(screen.getByRole("button", { name: "비밀번호 변경" }));
}

describe("PasswordChangeForm", () => {
  it("goes to chat after the forced change, as before", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    render(<PasswordChangeForm />);
    await changePassword();
    expect(push).toHaveBeenCalledWith("/chat");
  });

  it("stays on the personal page and says it worked (plan I-2)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    render(<PasswordChangeForm stayAfterChange />);
    await changePassword();
    expect(await screen.findByText("비밀번호를 바꿨습니다.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("현재 비밀번호")).toHaveValue("");
  });
});
