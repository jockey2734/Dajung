import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AccountsTab } from "@/components/admin/accounts-tab";
import {
  ACCOUNT_TERM_MONTHS,
  addMonthsClamped,
  dateInputToExpiresAt,
  toDateInputValue,
} from "@/lib/account-term";
import type { AdminUserOut, Role } from "@/types/admin";

afterEach(() => {
  cleanup();
});

const owner: AdminUserOut = {
  id: "owner-1",
  name: "임운하",
  nickname: null,
  email: "owner@example.com",
  title: null,
  role: "owner",
  status: "active",
  expires_at: null,
  last_seen_at: null,
  must_change_password: false,
  can_edit_pantry: false,
};

const staff: AdminUserOut = {
  id: "staff-1",
  name: "운영진",
  nickname: "차덕후",
  email: "staff@example.com",
  title: "총무부장",
  role: "staff",
  status: "active",
  expires_at: "2027-01-01T00:00:00Z",
  last_seen_at: null,
  must_change_password: false,
  can_edit_pantry: false,
};

const member: AdminUserOut = {
  id: "member-1",
  name: "부원",
  nickname: null,
  email: "member@example.com",
  title: null,
  role: "member",
  status: "active",
  expires_at: null,
  last_seen_at: null,
  must_change_password: false,
  can_edit_pantry: false,
};

const president: AdminUserOut = {
  id: "president-1",
  name: "회장",
  nickname: null,
  email: "president@example.com",
  title: "회장",
  role: "president",
  status: "active",
  expires_at: null,
  last_seen_at: null,
  must_change_password: false,
  can_edit_pantry: false,
};

function renderTab({
  viewerRole = "owner" as Role,
  viewerId = "owner-1",
  users = [owner, staff, member],
  onResetPassword = vi.fn().mockResolvedValue({ temporary_password: "temp-secret-12" }),
  onUpdate = vi.fn().mockResolvedValue(staff),
  onChangeRole = vi.fn().mockResolvedValue(staff),
} = {}) {
  render(
    <AccountsTab
      viewerId={viewerId}
      viewerRole={viewerRole}
      users={users}
      onUpdate={onUpdate}
      onResetPassword={onResetPassword}
      onChangeRole={onChangeRole}
    />,
  );
  return onResetPassword;
}

describe("AccountsTab temporary password (webapp-spec S20)", () => {
  it("shows the plaintext exactly once — reopening the dialog shows nothing", async () => {
    const user = userEvent.setup();
    const onResetPassword = renderTab();

    const resetButtons = screen.getAllByRole("button", { name: "비번 재설정" });
    await user.click(resetButtons[1]);
    await user.click(screen.getByRole("button", { name: "임시 비밀번호 발급" }));

    expect(await screen.findByText("temp-secret-12")).toBeInTheDocument();
    expect(screen.getByText(/한 번만 표시됩니다.*카톡·문자로만 전달/)).toBeInTheDocument();
    expect(onResetPassword).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "닫기" }));
    await user.click(screen.getAllByRole("button", { name: "비번 재설정" })[1]);

    // The plaintext is gone for good — no auto re-issue on reopen.
    // 평문은 영구히 사라졌다 — 다시 열어도 자동 재발급되지 않는다.
    expect(screen.queryByText("temp-secret-12")).not.toBeInTheDocument();
    expect(onResetPassword).toHaveBeenCalledTimes(1);
  });
});

describe("AccountsTab owner-row protection (webapp-spec S20)", () => {
  it("disables owner-row actions for a president viewer", () => {
    renderTab({ viewerRole: "president", viewerId: "president-1" });

    // Row order matches the users prop: index 0 = owner row.
    // 행 순서는 users prop 순서 — index 0 = owner 행.
    const suspendButtons = screen.getAllByRole("button", { name: "중지" });
    const resetButtons = screen.getAllByRole("button", { name: "비번 재설정" });
    expect(suspendButtons[0]).toBeDisabled();
    expect(resetButtons[0]).toBeDisabled();
    expect(suspendButtons[1]).toBeEnabled();
    expect(resetButtons[1]).toBeEnabled();
  });

  it("disables self-suspend even for the owner viewer", () => {
    renderTab();
    expect(screen.getAllByRole("button", { name: "중지" })[0]).toBeDisabled();
  });
});

describe("AccountsTab names (plan I-2)", () => {
  it("keeps the real name and adds the nickname", () => {
    renderTab();
    expect(screen.getByText("운영진 (차덕후)")).toBeInTheDocument();
    expect(screen.getByText("임운하")).toBeInTheDocument();
  });
});

describe("AccountsTab edit dialog (직책·실명)", () => {
  it("lets the owner change the job title and fix a real name", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(staff);
    renderTab({ onUpdate });

    await user.click(screen.getAllByRole("button", { name: "정보 수정" })[1]);
    const title = screen.getByLabelText("직책");
    expect(title).toHaveValue("총무부장");
    await user.clear(title);
    await user.type(title, "원로");
    const name = screen.getByLabelText("실명");
    await user.clear(name);
    await user.type(name, "고친 이름");
    await user.click(screen.getByRole("button", { name: "저장" }));

    expect(onUpdate).toHaveBeenCalledWith("staff-1", { title: "원로", name: "고친 이름" });
  });

  it("clears the title with a blank and leaves an unchanged name out", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(staff);
    renderTab({ onUpdate });

    await user.click(screen.getAllByRole("button", { name: "정보 수정" })[1]);
    await user.clear(screen.getByLabelText("직책"));
    await user.click(screen.getByRole("button", { name: "저장" }));

    expect(onUpdate).toHaveBeenCalledWith("staff-1", { title: null });
  });

  it("gives a president the job title only, and not on the owner row", async () => {
    // Owner decision 2026-12-06: only the owner fixes a real name (API: 403 otherwise).
    // 운하 결정 2026-12-06: 실명은 owner만 고친다 (API는 그 밖에 403).
    const user = userEvent.setup();
    renderTab({ viewerRole: "president", viewerId: "pres-1" });

    const buttons = screen.getAllByRole("button", { name: "정보 수정" });
    expect(buttons[0]).toBeDisabled();
    await user.click(buttons[1]);
    expect(screen.getByLabelText("직책")).toBeInTheDocument();
    expect(screen.queryByLabelText("실명")).not.toBeInTheDocument();
  });
});

function row(email: string) {
  const cell = screen.getByText(email).closest("tr");
  expect(cell).not.toBeNull();
  return within(cell as HTMLElement);
}

describe("AccountsTab roles (ADR-034)", () => {
  it("labels members and gives them no term to extend", () => {
    renderTab();
    const memberRow = row("member@example.com");
    expect(memberRow.getByText("일반 부원")).toBeInTheDocument();
    expect(memberRow.queryByRole("button", { name: "임기 수정" })).toBeNull();
  });

  it("offers role changes only between 집행부 and 일반 부원", () => {
    renderTab();
    expect(row("staff@example.com").getByRole("button", { name: "일반 부원으로" })).toBeEnabled();
    expect(row("member@example.com").getByRole("button", { name: "집행부로 지정" })).toBeEnabled();
    const ownerRow = row("owner@example.com");
    expect(ownerRow.queryByRole("button", { name: "일반 부원으로" })).not.toBeInTheDocument();
    expect(ownerRow.queryByRole("button", { name: "집행부로 지정" })).not.toBeInTheDocument();
  });

  it("demotes staff after a warning about locked documents", async () => {
    const user = userEvent.setup();
    const onChangeRole = vi.fn().mockResolvedValue({ ...staff, role: "member", expires_at: null });
    renderTab({ onChangeRole });

    await user.click(row("staff@example.com").getByRole("button", { name: "일반 부원으로" }));
    expect(screen.getByText(/자료·파일 목록이 바로 잠기고/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "변경" }));

    expect(onChangeRole).toHaveBeenCalledWith("staff-1", "member", undefined);
  });

  it("promotes a member with a 7-month term by default", async () => {
    const user = userEvent.setup();
    const onChangeRole = vi.fn().mockResolvedValue({ ...member, role: "staff" });
    renderTab({ onChangeRole });

    await user.click(row("member@example.com").getByRole("button", { name: "집행부로 지정" }));
    const expected = toDateInputValue(addMonthsClamped(new Date(), ACCOUNT_TERM_MONTHS));
    expect(screen.getByLabelText("임기 만료일")).toHaveValue(expected);
    await user.click(screen.getByRole("button", { name: "지정" }));

    expect(onChangeRole).toHaveBeenCalledWith(
      "member-1",
      "staff",
      dateInputToExpiresAt(expected),
    );
  });

  it("keeps the dialog open with the API's message when a change fails", async () => {
    const user = userEvent.setup();
    const onChangeRole = vi.fn().mockRejectedValue(new Error("임기 끝은 지금보다 뒤여야 합니다."));
    renderTab({ onChangeRole });

    await user.click(row("member@example.com").getByRole("button", { name: "집행부로 지정" }));
    await user.click(screen.getByRole("button", { name: "지정" }));

    expect(await screen.findByText("임기 끝은 지금보다 뒤여야 합니다.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "지정" })).toBeInTheDocument();
  });
});

describe("AccountsTab staff end dates (ADR-034, 2026-12-10)", () => {
  it("shows owner and president as 무기한 with nothing to edit", () => {
    renderTab({ users: [owner, president, staff, member] });
    for (const email of ["owner@example.com", "president@example.com"]) {
      expect(row(email).getByText("무기한")).toBeInTheDocument();
      expect(row(email).queryByRole("button", { name: "임기 수정" })).toBeNull();
    }
  });

  it("opens the dialog from the staff date and saves the end of that day in KST", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(staff);
    renderTab({ onUpdate });

    await user.click(row("staff@example.com").getByRole("button", { name: "2027-01-01 임기 수정" }));
    expect(screen.getByText("임기 수정 — 운영진")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `+${ACCOUNT_TERM_MONTHS}개월` }));
    await user.click(screen.getByRole("button", { name: "저장" }));

    const expected = toDateInputValue(addMonthsClamped(new Date(), ACCOUNT_TERM_MONTHS));
    expect(onUpdate).toHaveBeenCalledWith("staff-1", {
      expires_at: dateInputToExpiresAt(expected),
    });
  });

  it("refuses a date before today", async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(row("staff@example.com").getByRole("button", { name: "임기 수정" }));
    const input = screen.getByLabelText("만료일");
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    await user.clear(input);
    await user.type(input, toDateInputValue(yesterday));

    expect(input).toHaveAttribute("min", toDateInputValue(new Date()));
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("marks a staff date that has already passed", () => {
    renderTab({ users: [owner, { ...staff, expires_at: "2020-01-01T14:59:59Z" }] });
    expect(
      row("staff@example.com").getByRole("button", { name: "2020-01-01 임기 수정" }),
    ).toHaveClass("text-semantic-error");
  });
});

describe("AccountsTab 찻장 편집 switch (ADR-034, 2026-12-10)", () => {
  it("is offered on member rows only and sends the flipped value", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue({ ...member, can_edit_pantry: true });
    renderTab({ onUpdate });

    const buttons = screen.getAllByRole("button", { name: "찻장 편집 허락" });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0]);

    expect(onUpdate).toHaveBeenCalledWith(member.id, { can_edit_pantry: true });
  });

  it("shows granted members with a badge and an off button", () => {
    renderTab({ users: [owner, { ...member, can_edit_pantry: true }] });
    expect(screen.getByText("찻장 편집")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "찻장 편집 끄기" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
