import { describe, expect, it } from "vitest";
import {
  changesSince,
  dateProblem,
  dayLabel,
  evidenceLines,
  groupBySemester,
  isPresent,
  lineMark,
  listTitle,
  memoLines,
  newLine,
  savedState,
  semesterRange,
  toDraft,
  withPresence,
} from "@/lib/minutes";
import type { MinutesListItem, MinutesState, RosterMember } from "@/types/minutes";

const STATE: MinutesState = {
  meeting_date: "2027-01-09",
  kind: "regular",
  title: "2027-01-09 정기 회의",
  agenda: ["안건 하나"],
  attendees: [{ name: "가", department: "기획부", position: "부장" }],
  body: {
    content: [{ text: "첫 줄", evidence: "memo", by_ai: true }],
    todos: [{ text: "할 일", evidence: null, by_ai: false, department: "홍보부", due: "2027-01-15", done: false }],
    etc: [],
  },
};
const ROSTER: RosterMember[] = [
  { name: "나", department: "회장단", position: "회장" },
  { name: "가", department: "기획부", position: "부장" },
];

describe("dates and semesters", () => {
  it("bounds a semester, with the leap day", () => {
    expect(semesterRange("2026-2")).toEqual({ min: "2026-09-01", max: "2027-02-28" });
    expect(semesterRange("2027-2").max).toBe("2028-02-29");
    expect(semesterRange("2027-1")).toEqual({ min: "2027-03-01", max: "2027-08-31" });
  });

  it("names the weekday and refuses dates outside the semester", () => {
    expect(dayLabel("2027-01-09")).toBe("01.09 (토)");
    expect(dateProblem("2027-02-28", "2026-2")).toBeNull();
    expect(dateProblem("2027-03-01", "2026-2")).toContain("2026-2학기");
    expect(dateProblem("", "2026-2")).not.toBeNull();
  });
});

describe("list", () => {
  it("drops the date from an automatic title only", () => {
    expect(listTitle(STATE)).toBe("정기 회의");
    expect(listTitle({ ...STATE, title: "인수인계 회의" })).toBe("인수인계 회의");
  });

  it("puts the newest semester first", () => {
    const item = (id: string, semester: string) => ({ id, semester }) as MinutesListItem;
    const groups = groupBySemester([item("a", "2026-1"), item("b", "2026-2"), item("c", "2026-1")]);
    expect(groups.map(([semester, rows]) => [semester, rows.length])).toEqual([["2026-2", 1], ["2026-1", 2]]);
  });
});

describe("attendance", () => {
  it("keeps roster order and the people written in by hand", () => {
    const guest = { name: "손님", department: null, position: null };
    const all = withPresence([guest, ...STATE.attendees], ROSTER, () => true);
    expect(all.map((person) => person.name)).toEqual(["나", "가", "손님"]);
    expect(withPresence(all, ROSTER, () => false)).toEqual([guest]);
  });

  it("does not take a guest with a roster name for the roster person", () => {
    expect(isPresent([{ name: "가", department: null, position: null }], ROSTER[1])).toBe(false);
  });
});

describe("changesSince", () => {
  const saved = savedState(STATE);

  it("sends nothing for an untouched or an only-empty-row draft", () => {
    const draft = toDraft(STATE);
    expect(changesSince(saved, draft, "2026-2")).toEqual({});
    draft.body.content.push(newLine("  "));
    expect(changesSince(saved, draft, "2026-2")).toEqual({});
  });

  it("sends only the changed field, without the editor's row keys", () => {
    const draft = toDraft(STATE);
    draft.body.etc.push(newLine("다음 회의"));
    const changes = changesSince(saved, draft, "2026-2");
    expect(Object.keys(changes)).toEqual(["body"]);
    expect(changes.body?.etc).toEqual([{ text: "다음 회의", evidence: null, by_ai: false }]);
    expect(changes.body?.content).toEqual(STATE.body.content);
  });

  it("holds back a blank title and a date from another semester", () => {
    const draft = { ...toDraft(STATE), title: " ", meeting_date: "2027-03-02", agenda: [] };
    expect(changesSince(saved, draft, "2026-2")).toEqual({ agenda: [] });
  });
});

describe("evidence", () => {
  const memo = "신입 모집 시작\n\n  다과 예산 3만원  \r\n논의만 함";

  it("marks a memo line the way the api does", () => {
    // The same pair is in api/tests/test_minutes_draft.py.
    // 같은 쌍이 api/tests/test_minutes_draft.py에도 있다.
    expect(lineMark(" 다과 예산 3만원 ")).toBe("1742e844");
  });

  it("finds the lines a row points at, wherever they moved", () => {
    const lines = memoLines(`새 줄\n${memo}`);
    const [found] = evidenceLines("memo:1742e844", lines) ?? [];
    expect(found.text).toBe("다과 예산 3만원");
    expect(`새 줄\n${memo}`.slice(found.start, found.end)).toBe("다과 예산 3만원");
  });

  it("tells an edited-away line from a row with no memo source", () => {
    expect(evidenceLines("memo:1742e844", memoLines("다과 예산 4만원"))).toEqual([]);
    expect(evidenceLines(null, memoLines(memo))).toBeNull();
  });
});
