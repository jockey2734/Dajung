import { describe, expect, it } from "vitest";
import { EXTRA_TITLE, formFromSections, sectionsFromForm } from "@/lib/info-form";

const titles = (sections: { title: string }[]) => sections.map((s) => s.title);

describe("formFromSections", () => {
  it("always shows 회비 and 쓰는 플랫폼 first, even when nothing is saved", () => {
    const form = formFromSections([]);
    expect(form.fields.map((f) => [f.title, f.value, f.fixed])).toEqual([
      ["회비", "", true],
      ["쓰는 플랫폼", "", true],
    ]);
    expect(form.extra).toBe("");
  });

  it("puts one-line sections in fields and the 추가 정보 section in the free box", () => {
    const form = formFromSections([
      { title: "동아리방", body: "학생회관 3층" },
      { title: "쓰는 플랫폼", body: "Teams" },
      { title: EXTRA_TITLE, body: "신입 환영회는 3월." },
      { title: "회비", body: "학기 3만 원" },
    ]);
    expect(form.fields.map((f) => [f.title, f.value, f.fixed])).toEqual([
      ["회비", "학기 3만 원", true],
      ["쓰는 플랫폼", "Teams", true],
      ["동아리방", "학생회관 3층", false],
    ]);
    expect(form.extra).toBe("신입 환영회는 3월.");
  });

  it("moves an old multi-line section into the free box and leaves its field empty", () => {
    const form = formFromSections([
      { title: "회비", body: "학기마다 걷는다.\n### 학기별 변화\n- 25-1: 3만 원" },
      { title: EXTRA_TITLE, body: "기타 메모" },
    ]);
    expect(form.fields[0]).toMatchObject({ title: "회비", value: "" });
    expect(form.extra).toBe("기타 메모\n\n### 회비\n학기마다 걷는다.\n### 학기별 변화\n- 25-1: 3만 원");
  });
});

describe("sectionsFromForm", () => {
  it("sends filled fields, then the free box, and skips empty default fields", () => {
    const form = formFromSections([{ title: "회비", body: "학기 3만 원" }]);
    form.extra = "  메모  ";
    expect(sectionsFromForm(form)).toEqual([
      { title: "회비", body: "학기 3만 원" },
      { title: EXTRA_TITLE, body: "메모" },
    ]);
  });

  it("keeps an added field with a name even before it has a value", () => {
    const form = formFromSections([]);
    form.fields.push({ key: 99, title: "동아리방", value: "", fixed: false });
    expect(titles(sectionsFromForm(form))).toEqual(["동아리방"]);
  });

  it("round-trips a saved form unchanged", () => {
    const saved = [
      { title: "회비", body: "학기 3만 원" },
      { title: "쓰는 플랫폼", body: "Teams" },
      { title: "동아리방", body: "학생회관 3층" },
      { title: EXTRA_TITLE, body: "메모" },
    ];
    expect(sectionsFromForm(formFromSections(saved))).toEqual(saved);
  });
});
