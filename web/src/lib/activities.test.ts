import { describe, expect, it } from "vitest";

import {
  cupFamily,
  dateLabel,
  entryDate,
  formProblem,
  kindsPresent,
  noteIsLong,
  oldestFirst,
  placeLine,
  semesterLabel,
} from "@/lib/activities";
import { ACTIVITY_KINDS, type Activity, type ActivityIn } from "@/types/activities";

const make = (over: Partial<Activity>): Activity => ({
  id: "a",
  start_date: "2026-12-13",
  end_date: null,
  semester: "2026-2",
  kind: "다회",
  title: "테스트",
  place: null,
  attendees: null,
  note: null,
  tastes: [],
  teas: [],
  created_at: "2026-12-13T10:00:00Z",
  updated_at: "2026-12-13T10:00:00Z",
  ...over,
});

const body = (over: Partial<ActivityIn>): ActivityIn => ({
  start_date: "2026-12-13",
  end_date: null,
  kind: "다회",
  title: "테스트",
  place: null,
  attendees: null,
  note: null,
  tastes: [],
  teas: [],
  ...over,
});

describe("activity helpers (활동 기록, 2026-12-15)", () => {
  it("labels days and ranges the way the spec writes them", () => {
    expect(dateLabel("2026-12-13", null)).toBe("12.13 (일)");
    expect(dateLabel("2026-12-12", "2026-12-12")).toBe("12.12 (토)");
    expect(dateLabel("2026-09-11", "2026-09-13")).toBe("9.11–13");
    expect(dateLabel("2027-02-27", "2027-03-02")).toBe("2.27–3.2");
    expect(semesterLabel("2026-2")).toBe("2026년 2학기");
  });

  it("fills the cup with the first tea served, or leaves it empty", () => {
    expect(cupFamily(make({}))).toBeNull();
    const teas = [
      { pantry_item_id: null, name: "숙차", family: "보이차" as const, in_pantry: false },
      { pantry_item_id: null, name: "녹차", family: "녹차" as const, in_pantry: false },
    ];
    expect(cupFamily(make({ teas }))).toBe("보이차");
  });

  it("orders cups oldest first and lists only kinds present, in the fixed order", () => {
    const list = [
      make({ id: "c", start_date: "2026-11-02", kind: "카페탐방" }),
      make({ id: "a", start_date: "2026-09-05", kind: "MT" }),
      make({ id: "b", start_date: "2026-10-01", kind: "카페탐방" }),
    ];
    expect(oldestFirst(list).map((a) => a.id)).toEqual(["a", "b", "c"]);
    expect(kindsPresent(list, ACTIVITY_KINDS)).toEqual(["카페탐방", "MT"]);
    expect(placeLine({ place: "동아리방", attendees: 12 })).toBe("동아리방 · 12명");
    expect(placeLine({ place: null, attendees: 0 })).toBe("0명");
  });

  it("catches the form's mistakes before the API does", () => {
    expect(formProblem(body({}))).toBeNull();
    expect(formProblem(body({ start_date: "" }))).toBe("날짜를 골라 주세요.");
    expect(formProblem(body({ title: "  " }))).toBe("제목을 적어 주세요.");
    expect(formProblem(body({ end_date: "2026-12-12" }))).toBe("끝나는 날이 시작하는 날보다 빠릅니다.");
    expect(formProblem(body({ attendees: 301 }))).not.toBeNull();
    expect(formProblem(body({ teas: [{ pantry_item_id: null, name: " ", family: "기타" }] }))).not.toBeNull();
  });
});

describe("journal date column and folding (2026-12-16)", () => {
  it("shows the day big, the weekday, and ~end for several days", () => {
    expect(entryDate("2026-12-16", null)).toEqual({ day: "12.16", weekday: "수요일", until: null });
    expect(entryDate("2026-09-11", "2026-09-13")).toEqual({ day: "9.11", weekday: "금요일", until: "~9.13" });
    expect(entryDate("2026-09-11", "2026-09-11").until).toBeNull();
  });

  it("folds only memos longer than about three lines", () => {
    expect(noteIsLong("짧은 메모")).toBe(false);
    expect(noteIsLong("가".repeat(141))).toBe(true);
    expect(noteIsLong("1\n2\n3\n4")).toBe(true);
  });
});
