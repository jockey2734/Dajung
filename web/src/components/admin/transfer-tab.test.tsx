import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AdminUserOut, PresidentUserOut } from "@/types/admin";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn() }),
}));

const { TransferTab } = await import("@/components/admin/transfer-tab");

afterEach(() => {
  cleanup();
  pushMock.mockReset();
});

const staffUser: AdminUserOut = {
  id: "staff-1",
  name: "차기 회장",
  nickname: null,
  email: "next@example.com",
  title: null,
  role: "staff",
  status: "active",
  expires_at: "2027-01-01T00:00:00Z",
  last_seen_at: null,
  must_change_password: false,
  can_edit_pantry: false,
};

const presidentUser: PresidentUserOut = {
  id: "president-1",
  name: "현재 회장",
  email: "president@example.com",
  title: "회장",
  role: "president",
  expires_at: "2027-01-01T00:00:00Z",
};

function renderTab(
  president: PresidentUserOut | null = presidentUser,
  onTransfer = vi.fn().mockResolvedValue(undefined),
) {
  render(
    <TransferTab
      viewerRole="owner"
      president={president}
      users={[staffUser]}
      transfers={[]}
      onTransfer={onTransfer}
    />,
  );
  return onTransfer;
}

describe("TransferTab double confirm (webapp-spec S20)", () => {
  it("does not call the API on the first click — only after the confirm re-click", async () => {
    const user = userEvent.setup();
    const onTransfer = renderTab();

    await user.click(screen.getByRole("button", { name: "권한 이양" }));
    await user.selectOptions(screen.getByLabelText("차기 회장"), "staff-1");

    // First click arms the dialog: warning appears, nothing is sent yet.
    // 첫 클릭은 무장만: 경고가 뜨고 아직 아무것도 전송되지 않는다.
    await user.click(screen.getByRole("button", { name: "권한 이양" }));
    expect(onTransfer).not.toHaveBeenCalled();
    expect(screen.getByText(/관리자 권한이 사라집니다/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "권한 이양 확인" }));
    expect(onTransfer).toHaveBeenCalledWith("staff-1", "");
  });

  it("disarms when the selected target changes", async () => {
    const user = userEvent.setup();
    const onTransfer = renderTab();

    await user.click(screen.getByRole("button", { name: "권한 이양" }));
    await user.selectOptions(screen.getByLabelText("차기 회장"), "staff-1");
    await user.click(screen.getByRole("button", { name: "권한 이양" }));
    expect(screen.getByRole("button", { name: "권한 이양 확인" })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("차기 회장"), "");
    expect(screen.queryByRole("button", { name: "권한 이양 확인" })).not.toBeInTheDocument();
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it("describes an initial appointment when no president exists", async () => {
    const user = userEvent.setup();
    renderTab(null);

    await user.click(screen.getByRole("button", { name: "권한 이양" }));
    await user.selectOptions(screen.getByLabelText("차기 회장"), "staff-1");
    await user.click(screen.getByRole("button", { name: "권한 이양" }));

    expect(
      screen.getByText(
        "임명 즉시 해당 운영진이 관리자(회장) 권한을 갖습니다. 계속하려면 아래 확인 버튼을 다시 눌러 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("shows what the transfer does before arming, and alerts once armed (2026-12-13)", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "권한 이양" }));
    const notice = screen.getByText("이양 즉시 기존 회장의 관리자 권한이 사라집니다.");
    expect(notice).toHaveAttribute("data-armed", "false");
    expect(screen.queryByRole("alert")).toBeNull();
    await user.selectOptions(screen.getByLabelText("차기 회장"), "staff-1");
    await user.click(screen.getByRole("button", { name: "권한 이양" }));
    expect(screen.getByRole("alert")).toHaveTextContent("계속하려면 아래 확인 버튼을 다시 눌러 주세요.");
  });
});

describe("TransferTab look (2026-12-13)", () => {
  it("shows a monogram, the open-ended pill, and a first-appointment pill with exact times", () => {
    render(
      <TransferTab
        viewerRole="owner"
        president={presidentUser}
        users={[staffUser]}
        transfers={[
          {
            id: "t-1",
            from_user: null,
            to_user: { id: "president-1", name: "현재 회장" },
            actor: { id: "owner-1", name: "운영자" },
            note: null,
            created_at: "2026-12-08T05:30:00Z",
          } as never,
        ]}
        onTransfer={vi.fn()}
      />,
    );
    expect(document.querySelector("[data-monogram]")).toHaveTextContent("현");
    // Named monogram tokens, so dark mode keeps a dark disc with gold (운하 brief, 2026-12-16).
    // 이름 붙은 모노그램 토큰이라 다크 모드에서도 금빛 글자의 짙은 원판 (운하 브리프, 2026-12-16).
    expect(document.querySelector("[data-monogram]")).toHaveClass("bg-monogram", "text-monogram-ink");
    expect(document.querySelector("[data-monogram]")?.getAttribute("class")).not.toMatch(/#[0-9A-Fa-f]{3,8}/);
    expect(screen.getByText("현직 회장 · 임기 무기한")).toBeInTheDocument();
    expect(screen.getByText("최초 임명")).toBeInTheDocument();
    expect(screen.getByText(/^2026\.12\.0[78] \d\d:30$/)).toBeInTheDocument();
    // The history table is flat: no rounded box, a strong header line (운하 2026-12-15).
    // 이력 표는 상자 없이 평평하게, 머리 줄에 진한 선 (운하 2026-12-15).
    const table = screen.getByRole("table");
    expect(table.parentElement).not.toHaveClass("rounded-xl");
    expect(table.querySelector("thead tr")).toHaveClass("border-hairline-strong");
  });
});
