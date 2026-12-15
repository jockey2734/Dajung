import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { RoleProvider } from "@/lib/role-context";
import { useActivities } from "@/lib/use-activities";
import type { Activity } from "@/types/activities";
import type { Role } from "@/types/admin";

import { ActivitiesClient } from "./activities-client";

vi.mock("@/lib/use-activities", () => ({ useActivities: vi.fn() }));
const mockUse = vi.mocked(useActivities);

const TEA_PARTY: Activity = {
  id: "a1",
  start_date: "2026-12-12",
  end_date: null,
  semester: "2026-2",
  kind: "티파티",
  title: "기말 티파티",
  place: "동아리방",
  attendees: 12,
  note: "**보이차**부터 마셨다.",
  tastes: ["흙향", "부드러움"],
  teas: [
    { pantry_item_id: "p1", name: "숙차", family: "보이차", in_pantry: true },
    { pantry_item_id: null, name: "鐵觀音", family: "우롱", in_pantry: false },
  ],
  created_at: "2026-12-12T10:00:00Z",
  updated_at: "2026-12-12T10:00:00Z",
};
const CAFE: Activity = {
  ...TEA_PARTY,
  id: "a2",
  start_date: "2026-10-03",
  kind: "카페탐방",
  title: "카페탐방",
  note: null,
  tastes: [],
  teas: [],
};

function state(activities: Activity[] | null, error: string | null = null) {
  mockUse.mockReturnValue({
    semesters: { semesters: ["2026-2", "2026-1"], current: "2026-2" },
    semester: "2026-2",
    setSemester: vi.fn(),
    activities,
    error,
    loading: activities === null && error === null,
    save: vi.fn(),
    remove: vi.fn(),
  });
}

const renderAs = (role: Role) =>
  render(
    <RoleProvider role={role}>
      <ActivitiesClient />
    </RoleProvider>,
  );

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ items: [] })));
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("ActivitiesClient (활동 기록, 2026-12-15)", () => {
  it("shows members the cups and cards with no write buttons", () => {
    state([TEA_PARTY, CAFE]);
    renderAs("member");

    expect(screen.getByRole("heading", { name: "활동 기록", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "연혁" })).toHaveAttribute("href", "/history");
    expect(screen.getByText("활동 2개")).toBeInTheDocument();
    // Cups run oldest first, the first one empty (no tea), the second 보이차.
    // 찻잔은 오래된 것부터: 첫 잔은 비었고(차 없음) 둘째는 보이차.
    const cups = within(screen.getByRole("list", { name: "학기 찻잔 줄" })).getAllByRole("button");
    expect(cups.map((cup) => cup.getAttribute("aria-label"))).toEqual(["10.3 (토) 카페탐방", "12.12 (토) 기말 티파티"]);
    expect(cups[0].querySelector("[data-liquor]")).toBeNull();
    expect(cups[1].querySelector("[data-liquor]")).toHaveAttribute("data-liquor", "보이차");
    expect(screen.queryByRole("button", { name: /활동 기록/ })).toBeNull();
  });

  it("opens a card in place with ordered teas, taste words and the note", async () => {
    const user = userEvent.setup();
    state([TEA_PARTY]);
    renderAs("member");

    // A tea still in 찻장 links there; one that left keeps only its name.
    // 찻장에 있는 차는 링크, 빠진 차는 이름만.
    expect(screen.getByRole("link", { name: /숙차/ })).toHaveAttribute("href", "/pantry");
    expect(screen.queryByRole("link", { name: /鐵觀音/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: /기말 티파티/, expanded: false }));
    expect(screen.getByRole("button", { name: /기말 티파티/, expanded: true })).toBeInTheDocument();
    expect(screen.getByText("부드러움")).toBeInTheDocument();
    expect(screen.getByText("보이차", { selector: "strong" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "수정" })).toBeNull();
  });

  it("filters by kind and shows the empty and error states", async () => {
    const user = userEvent.setup();
    state([TEA_PARTY, CAFE]);
    renderAs("member");
    await user.click(screen.getByRole("button", { name: "카페탐방", pressed: false }));
    const cards = within(screen.getByRole("list", { name: "기록 목록" }));
    expect(cards.queryByText("기말 티파티")).toBeNull();
    cleanup();

    state([]);
    renderAs("staff");
    expect(screen.getByText("이 학기에는 아직 기록이 없습니다.")).toBeInTheDocument();
    expect(screen.getByText(/첫 기록을 남겨 보세요/)).toBeInTheDocument();
    cleanup();

    state(null, "활동 기록을 불러오지 못했습니다.");
    renderAs("member");
    expect(screen.getByRole("alert")).toHaveTextContent("활동 기록을 불러오지 못했습니다.");
  });

  it("gives 집행부 the entry sheet, which checks the form before saving", async () => {
    const user = userEvent.setup();
    state([TEA_PARTY]);
    renderAs("staff");

    await user.click(screen.getByRole("button", { name: /기말 티파티/, expanded: false }));
    expect(screen.getByRole("button", { name: "수정" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "삭제" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "활동 기록" }));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByText("새 활동 기록")).toBeInTheDocument();
    await user.click(sheet.getByRole("button", { name: "저장" }));
    expect(sheet.getByRole("alert")).toHaveTextContent("날짜를 골라 주세요.");
    expect(mockUse.mock.results[0].value.save).not.toHaveBeenCalled();
  });
});
