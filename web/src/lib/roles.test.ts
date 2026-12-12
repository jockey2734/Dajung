import { describe, expect, it } from "vitest";
import { ROLE_LABELS, canEditPantry, isExecutive, showsPage } from "./roles";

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

  it("shows members chat and 찻장 only; everyone else every page", () => {
    const pages = ["/chat", "/pantry", "/files", "/info", "/history"];
    expect(pages.map((h) => showsPage("member", h))).toEqual([true, true, false, false, false]);
    expect(showsPage("staff", "/history")).toBe(true);
    expect(showsPage("staff", "/files")).toBe(true);
    expect(showsPage(null, "/info")).toBe(true);
  });

  it("lets executives and granted members edit the 찻장", () => {
    expect(canEditPantry({ role: "staff", can_edit_pantry: false })).toBe(true);
    expect(canEditPantry({ role: "member", can_edit_pantry: false })).toBe(false);
    expect(canEditPantry({ role: "member", can_edit_pantry: true })).toBe(true);
    expect(canEditPantry(null)).toBe(true);
  });
});
