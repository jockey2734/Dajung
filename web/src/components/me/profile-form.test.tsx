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
    expect(screen.getByText("가상 실명", { selector: "p" })).toBeInTheDocument();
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

    await user.type(screen.getByLabelText("별명"), "!");
    await user.click(screen.getByRole("button", { name: "별명 저장" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("별명은 30자까지 쓸 수 있습니다.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the avatar letter, role pills and the name others will see as you type", async () => {
    const user = userEvent.setup();
    render(<ProfileForm me={me} />);
    expect(document.querySelector("[data-avatar]")).toHaveTextContent("가");
    // The avatar reads named monogram tokens, no raw hex (운하 brief, 2026-12-16).
    // 아바타는 날 hex 없이 이름 붙은 모노그램 토큰을 쓴다 (운하 브리프, 2026-12-16).
    expect(document.querySelector("[data-avatar]")).toHaveClass("text-monogram-ink", "border-monogram-ring/50");
    expect(document.querySelector("[data-avatar]")?.getAttribute("class")).not.toMatch(/#[0-9A-Fa-f]{3,8}/);
    expect(screen.getByText(/화면 표시 이름/)).toHaveTextContent("화면 표시 이름: 가상 실명");
    expect(screen.getByRole("button", { name: "별명 저장" })).toBeDisabled();

    await user.type(screen.getByLabelText("별명"), "차덕후");
    expect(screen.getByText(/화면 표시 이름/)).toHaveTextContent("화면 표시 이름: 차덕후");
    expect(screen.getByRole("button", { name: "별명 저장" })).toBeEnabled();
    // The avatar changes only once the nickname is saved.
    // 아바타는 별명을 저장한 뒤에야 바뀐다.
    expect(document.querySelector("[data-avatar]")).toHaveTextContent("가");

    await user.clear(screen.getByLabelText("별명"));
    expect(screen.getByRole("button", { name: "별명 저장" })).toBeDisabled();
  });
  // 별명 on one row with its button and one helper line (운하 improve.md, 2026-12-15).
  // 별명 칸과 버튼을 한 줄에, 안내 한 줄 (운하 improve.md, 2026-12-15).
  it("keeps 별명 and its button on one row, with the helper line tied to the box", () => {
    render(<ProfileForm me={me} />);
    const box = screen.getByLabelText("별명");
    const button = screen.getByRole("button", { name: "별명 저장" });
    expect(box.parentElement).toBe(button.parentElement);
    const help = document.getElementById(box.getAttribute("aria-describedby") ?? "");
    expect(help).toHaveTextContent("화면 표시 이름: 가상 실명 · 실명 오타는 관리자에게 말해 주세요.");
  });

  it("leaves out the 직책 pill when there is no title", () => {
    render(<ProfileForm me={{ ...me, title: null }} />);
    expect(screen.getByText("역할")).toBeInTheDocument();
    expect(screen.queryByText("직책")).toBeNull();
  });
});
