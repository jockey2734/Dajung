import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Me } from "@/lib/server-me";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

const { ProfileForm } = await import("@/components/me/profile-form");

const me: Me = {
  id: "user-1",
  email: "staff@example.com",
  name: "가상 실명",
  nickname: null,
  title: "총무부장",
  role: "staff",
  must_change_password: false,
  can_edit_pantry: false,
  memory_enabled: true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockClear();
});

describe("ProfileForm (plan I-2)", () => {
  it("shows the account as text the user cannot edit", () => {
    render(<ProfileForm me={me} />);
    expect(screen.getByText("가상 실명")).toBeInTheDocument();
    expect(screen.getByText("staff@example.com")).toBeInTheDocument();
    expect(screen.getByText("집행부")).toBeInTheDocument();
    expect(screen.getByText("총무부장")).toBeInTheDocument();
    // Owner decision 2026-12-06: the real name is not self-editable.
    // 운하 결정 2026-12-06: 실명은 본인이 고칠 수 없다.
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByText(/실명 오타는 관리자에게/)).toBeInTheDocument();
  });

  it("saves the nickname and refreshes the top bar", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(Response.json({ ...me, nickname: "차덕후" }));
    vi.stubGlobal("fetch", fetchSpy);
    const user = userEvent.setup();
    render(<ProfileForm me={me} />);

    await user.type(screen.getByLabelText("별명"), "차덕후");
    await user.click(screen.getByRole("button", { name: "별명 저장" }));

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/me",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ nickname: "차덕후" }) }),
    );
    expect(await screen.findByText("별명을 저장했습니다.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shows why a nickname was refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ error: { code: "validation" } }, { status: 422 })),
    );
    const user = userEvent.setup();
    render(<ProfileForm me={{ ...me, nickname: "옛 별명" }} />);

    await user.click(screen.getByRole("button", { name: "별명 저장" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("별명은 30자까지 쓸 수 있습니다.");
    expect(refresh).not.toHaveBeenCalled();
  });
});
