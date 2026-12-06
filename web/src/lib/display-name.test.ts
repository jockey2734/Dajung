import { describe, expect, it } from "vitest";
import { displayName } from "@/lib/display-name";

describe("displayName (plan I-2)", () => {
  it("shows the nickname when there is one, else the real name", () => {
    expect(displayName({ name: "가상 실명", nickname: "차덕후" })).toBe("차덕후");
    expect(displayName({ name: "가상 실명", nickname: null })).toBe("가상 실명");
    expect(displayName({ name: "가상 실명", nickname: "  " })).toBe("가상 실명");
  });

  it("keeps the real name next to the nickname for admins", () => {
    expect(displayName({ name: "가상 실명", nickname: "차덕후" }, "admin")).toBe(
      "가상 실명 (차덕후)",
    );
    expect(displayName({ name: "가상 실명", nickname: null }, "admin")).toBe("가상 실명");
  });
});
