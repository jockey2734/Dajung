import { describe, expect, it } from "vitest";
import { accountCounts, filterAccounts } from "@/lib/accounts-view";
import type { AdminUserOut } from "@/types/admin";

const make = (id: string, role: AdminUserOut["role"], status: AdminUserOut["status"], nickname: string | null = null) =>
  ({ id, name: `이름${id}`, nickname, email: `${id}@example.com`, role, status }) as AdminUserOut;

const users = [
  make("a", "owner", "active"),
  make("b", "staff", "suspended"),
  make("c", "member", "active", "차덕후"),
  make("d", "member", "active"),
];

describe("accounts view (2026-12-13)", () => {
  it("counts by role whatever the status, and suspended apart", () => {
    expect(accountCounts(users)).toEqual({ all: 4, executive: 2, member: 2, suspended: 1 });
  });

  it("filters by group and by name, nickname or email", () => {
    expect(filterAccounts(users, "executive", "").map((u) => u.id)).toEqual(["a", "b"]);
    expect(filterAccounts(users, "suspended", "").map((u) => u.id)).toEqual(["b"]);
    expect(filterAccounts(users, "all", "덕후").map((u) => u.id)).toEqual(["c"]);
    expect(filterAccounts(users, "member", "D@EXAMPLE").map((u) => u.id)).toEqual(["d"]);
    expect(filterAccounts(users, "member", "  ").map((u) => u.id)).toEqual(["c", "d"]);
  });
});
