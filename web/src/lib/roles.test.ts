import { describe, expect, it } from "vitest";
import { ROLE_LABELS, isExecutive } from "./roles";

describe("roles (ADR-034)", () => {
  it("names every role the way the club says it", () => {
    expect(ROLE_LABELS).toEqual({
      owner: "운영자",
      president: "회장",
      staff: "집행부",
      member: "일반 부원",
    });
  });

  it("treats everyone but normal members as 집행부", () => {
    expect(isExecutive("owner")).toBe(true);
    expect(isExecutive("president")).toBe(true);
    expect(isExecutive("staff")).toBe(true);
    expect(isExecutive("member")).toBe(false);
  });
});
