import { describe, expect, it } from "vitest";
import { goneCount, isActive, signupText } from "@/lib/invitations-view";
import type { InvitationOut } from "@/types/admin";

const row = (patch: Partial<InvitationOut>) =>
  ({ status: "활성", used_at: null, signups: 0, ...patch }) as InvitationOut;

describe("invitations view (2026-12-13)", () => {
  it("formats reusable and old single-use codes alike", () => {
    expect(signupText(row({ signups: 2 }))).toBe("2명 가입");
    expect(signupText(row({ signups: 0 }))).toBe("0명 가입");
    expect(signupText(row({ status: "사용됨", used_at: "2026-12-05T03:00:00Z" }))).toMatch(/^1명 · 12월 [56]일$/);
  });

  it("counts signups that are no longer listed", () => {
    expect(goneCount(row({ signups: 3, signup_names: [{ name: "가", nickname: null }] }))).toBe(2);
    expect(goneCount(row({ signups: 1 }))).toBe(1);
    expect(goneCount(row({ used_at: "2026-12-05T03:00:00Z", signups: 0, signup_names: [{ name: "가", nickname: null }] }))).toBe(0);
  });

  it("treats only 활성 as active", () => {
    expect(isActive(row({}))).toBe(true);
    expect(isActive(row({ status: "만료" }))).toBe(false);
    expect(isActive(row({ status: "사용됨" }))).toBe(false);
  });
});
