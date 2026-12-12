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

// Cards and table both render (CSS picks one), so rows are read from the table.
// 카드와 표가 둘 다 그려진다 (CSS가 하나를 고른다). 행은 표에서 읽는다.
function table() {
  return within(screen.getByRole("table"));
}

function row(email: string) {
  const cell = table().getByText(email).closest("tr");
  expect(cell).not.toBeNull();
  return within(cell as HTMLElement);
}

// Opens the row's ⋯ menu (운하 2026-12-13) and returns the named item.
// 그 행의 ⋯ 메뉴를 열고 (운하 2026-12-13) 이름이 맞는 항목을 돌려준다.
async function menuItem(user: ReturnType<typeof userEvent.setup>, email: string, name: string) {
  await user.click(row(email).getByRole("button", { name: / 메뉴$/ }));
  return screen.findByRole("menuitem", { name });
}

const isDisabled = (item: HTMLElement) => item.getAttribute("aria-disabled") === "true";

describe("AccountsTab temporary password (webapp-spec S20)", () => {
  it("shows the plaintext exactly once — reopening the dialog shows nothing", async () => {
    const user = userEvent.setup();
    const onResetPassword = renderTab();

    await user.click(await menuItem(user, "staff@example.com", "비밀번호 재설정"));
    await user.click(screen.getByRole("button", { name: "임시 비밀번호 발급" }));

    expect(await screen.findByText("temp-secret-12")).toBeInTheDocument();
    expect(screen.getByText(/한 번만 표시됩니다.*카톡·문자로만 전달/)).toBeInTheDocument();
    expect(onResetPassword).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "닫기" }));
    await user.click(await menuItem(user, "staff@example.com", "비밀번호 재설정"));

    // The plaintext is gone for good — no auto re-issue on reopen.
    // 평문은 영구히 사라졌다 — 다시 열어도 자동 재발급되지 않는다.
    expect(screen.queryByText("temp-secret-12")).not.toBeInTheDocument();
    expect(onResetPassword).toHaveBeenCalledTimes(1);
  });
});

describe("AccountsTab owner-row protection (webapp-spec S20)", () => {
  it("disables owner-row actions for a president viewer", async () => {
    const user = userEvent.setup();
    renderTab({ viewerRole: "president", viewerId: "president-1" });

    expect(row("owner@example.com").getByRole("button", { name: "정보 수정" })).toBeDisabled();
    expect(isDisabled(await menuItem(user, "owner@example.com", "계정 중지"))).toBe(true);
    expect(isDisabled(screen.getByRole("menuitem", { name: "비밀번호 재설정" }))).toBe(true);
    await user.keyboard("{Escape}");
    expect(isDisabled(await menuItem(user, "staff@example.com", "계정 중지"))).toBe(false);
    expect(isDisabled(screen.getByRole("menuitem", { name: "비밀번호 재설정" }))).toBe(false);
  });

  it("disables self-suspend even for the owner viewer", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(isDisabled(await menuItem(user, "owner@example.com", "계정 중지"))).toBe(true);
  });
});

describe("AccountsTab names (plan I-2)", () => {
  it("keeps the real name and adds the nickname", () => {
    renderTab();
    expect(table().getByText("운영진 (차덕후)")).toBeInTheDocument();
    expect(table().getByText("임운하")).toBeInTheDocument();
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


describe("AccountsTab roles (ADR-034)", () => {
  it("labels members and gives them no term to extend", () => {
    renderTab();
    const memberRow = row("member@example.com");
    expect(memberRow.getByText("일반 부원")).toBeInTheDocument();
    expect(memberRow.queryByRole("button", { name: "임기 수정" })).toBeNull();
  });

  it("offers role changes only between 집행부 and 일반 부원", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(isDisabled(await menuItem(user, "staff@example.com", "일반 부원으로"))).toBe(false);
    await user.keyboard("{Escape}");
    expect(isDisabled(await menuItem(user, "member@example.com", "집행부로 지정"))).toBe(false);
    await user.keyboard("{Escape}");
    await user.click(row("owner@example.com").getByRole("button", { name: / 메뉴$/ }));
    await screen.findByRole("menuitem", { name: "비밀번호 재설정" });
    expect(screen.queryByRole("menuitem", { name: "일반 부원으로" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "집행부로 지정" })).toBeNull();
  });

  it("demotes staff after a warning about locked documents", async () => {
    const user = userEvent.setup();
    const onChangeRole = vi.fn().mockResolvedValue({ ...staff, role: "member", expires_at: null });
    renderTab({ onChangeRole });

    await user.click(await menuItem(user, "staff@example.com", "일반 부원으로"));
    expect(screen.getByText(/자료·파일 목록이 바로 잠기고/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "변경" }));

    expect(onChangeRole).toHaveBeenCalledWith("staff-1", "member", undefined);
  });

  it("promotes a member with a 7-month term by default", async () => {
    const user = userEvent.setup();
    const onChangeRole = vi.fn().mockResolvedValue({ ...member, role: "staff" });
    renderTab({ onChangeRole });

    await user.click(await menuItem(user, "member@example.com", "집행부로 지정"));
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

    await user.click(await menuItem(user, "member@example.com", "집행부로 지정"));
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

    await user.click(await menuItem(user, "staff@example.com", "임기 수정"));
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

    await user.click(row("staff@example.com").getByRole("button", { name: / 메뉴$/ }));
    await screen.findByRole("menuitem", { name: "비밀번호 재설정" });
    expect(screen.queryByRole("menuitem", { name: "찻장 편집 허락" })).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(await menuItem(user, "member@example.com", "찻장 편집 허락"));

    expect(onUpdate).toHaveBeenCalledWith(member.id, { can_edit_pantry: true });
  });

  it("shows granted members with a badge and an off item", async () => {
    const user = userEvent.setup();
    renderTab({ users: [owner, { ...member, can_edit_pantry: true }] });
    expect(row("member@example.com").getByText("찻장 편집")).toBeInTheDocument();
    expect(await menuItem(user, "member@example.com", "찻장 편집 끄기")).toBeInTheDocument();
  });
});

describe("AccountsTab toolbar and cards (운하 2026-12-13)", () => {
  const suspended = { ...member, id: "member-2", name: "쉬는 부원", email: "rest@example.com", status: "suspended" as const };

  it("filters by group and search, and shows 중지 only when someone is suspended", async () => {
    const user = userEvent.setup();
    renderTab({ users: [owner, staff, member] });
    expect(screen.queryByRole("button", { name: /^중지/ })).toBeNull();
    expect(screen.getByText("총 3명")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^집행부/ }));
    expect(table().queryByText("member@example.com")).toBeNull();
    expect(table().getByText("staff@example.com")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^전체/ }));
    await user.type(screen.getByPlaceholderText("이름 또는 이메일 검색..."), "덕후");
    expect(table().getByText("staff@example.com")).toBeInTheDocument();
    expect(table().queryByText("owner@example.com")).toBeNull();
    await user.type(screen.getByPlaceholderText("이름 또는 이메일 검색..."), "없는");
    expect(screen.getByText("맞는 계정이 없습니다.")).toBeInTheDocument();
  });

  it("offers a 중지 pill with suspended accounts, and 계정 재개 in their menu", async () => {
    const user = userEvent.setup();
    renderTab({ users: [owner, member, suspended] });
    await user.click(screen.getByRole("button", { name: /^중지 1/ }));
    expect(table().getByText("rest@example.com")).toBeInTheDocument();
    expect(table().queryByText("member@example.com")).toBeNull();
    expect(await menuItem(user, "rest@example.com", "계정 재개")).toBeInTheDocument();
  });

  it("puts 정보 수정 inside the card menu on phones", async () => {
    const user = userEvent.setup();
    renderTab();
    const cards = within(document.querySelector("[data-account-cards]") as HTMLElement);
    expect(cards.queryByRole("button", { name: "정보 수정" })).toBeNull();
    const card = cards.getByText("staff@example.com").closest("li") as HTMLElement;
    await user.click(within(card).getByRole("button", { name: / 메뉴$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "정보 수정" }));
    expect(screen.getByLabelText("직책")).toHaveValue("총무부장");
  });
});
