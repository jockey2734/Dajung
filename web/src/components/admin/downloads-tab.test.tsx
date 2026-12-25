import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { DownloadsTab } = await import("@/components/admin/downloads-tab");

// 관리 → 내려받기 기록 (ADR-042, 운하 2026-12-25 "3a"). Neutral fixtures only.
// 관리 → 내려받기 기록 (ADR-042, 운하 2026-12-25 "3a"). 중립적인 예시만 쓴다.
const ENTRIES = [
  {
    id: "d-3",
    created_at: "2026-12-25T15:01:00Z",
    kind: "shared",
    file_name: "테스트 로고.png",
    user_name: "테스트 회장",
    user_email: "pres-test@example.com",
    user_role: "president",
  },
  {
    id: "d-2",
    created_at: "2026-12-25T11:31:00Z",
    kind: "document",
    file_name: "테스트 예산안.xlsx",
    user_name: "테스트 집행부",
    user_email: "staff-test@example.com",
    // An ended term turns 집행부 into 일반 부원; the row must not read as a member download.
    // 임기가 끝난 집행부는 일반 부원이 된다. 부원이 받은 것처럼 보이면 안 된다.
    user_role: "member",
  },
  {
    id: "d-1",
    created_at: "2026-12-25T01:00:00Z",
    kind: "document",
    file_name: "테스트 안내.pdf",
    user_name: "테스트 집행부",
    user_email: "staff-test@example.com",
    user_role: "staff",
  },
];

const fetchMock = vi.fn();
let rows: unknown[] = ENTRIES;
let failing = false;

beforeEach(() => {
  rows = ENTRIES;
  failing = false;
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/admin/downloads?limit=500") {
      if (failing) return Response.json({ error: { code: "x", message: "기록을 불러오지 못했습니다." } }, { status: 500 });
      return Response.json({ entries: rows });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("DownloadsTab (ADR-042)", () => {
  it("groups by Korean day with Korean times, the kind and the person", async () => {
    render(<DownloadsTab />);
    const days = await screen.findAllByRole("heading", { level: 2 });
    expect(days.map((day) => day.textContent)).toEqual([
      expect.stringMatching(/12월 26일 \(토\)$/),
      expect.stringMatching(/12월 25일 \(금\)$/),
    ]);
    const first = screen.getByText("테스트 로고.png").closest("li") as HTMLElement;
    expect(within(first).getByText("00:01")).toHaveAttribute("dateTime", "2026-12-25T15:01:00Z");
    expect(within(first).getByText("공유 파일")).toBeInTheDocument();
    expect(within(first).getByText("테스트 회장")).toHaveAttribute("title", "pres-test@example.com");
    const budget = screen.getByText("테스트 예산안.xlsx").closest("li") as HTMLElement;
    expect(within(budget).getByText("20:31")).toBeInTheDocument();
    expect(within(budget).getByText("자료 원본")).toBeInTheDocument();
    // No role badge, so an ended term never reads as a member download.
    // 역할 배지가 없어 끝난 임기가 부원 내려받기로 읽히지 않는다.
    expect(screen.queryByText("일반 부원")).toBeNull();
    expect(screen.getByText("3건")).toBeInTheDocument();
    expect(screen.getByText(/운영자와 회장만 봅니다/)).toBeInTheDocument();
  });

  it("searches people and file names and counts what is left", async () => {
    const user = userEvent.setup();
    render(<DownloadsTab />);
    const box = await screen.findByRole("searchbox", { name: "사람이나 파일 이름으로 찾기" });
    await user.type(box, "테스트집행부");
    expect(screen.getByText("2건 / 전체 3건")).toBeInTheDocument();
    expect(screen.queryByText("테스트 로고.png")).toBeNull();
    await user.clear(box);
    await user.type(box, "없는 사람");
    expect(screen.getByText("찾는 기록이 없습니다.")).toBeInTheDocument();
  });

  it("says when nothing was downloaded yet, without a search box", async () => {
    rows = [];
    render(<DownloadsTab />);
    expect(await screen.findByText("아직 내려받은 기록이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("shows the error with a way to try again", async () => {
    failing = true;
    const user = userEvent.setup();
    render(<DownloadsTab />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("기록을 불러오지 못했습니다.");
    failing = false;
    await user.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("테스트 안내.pdf")).toBeInTheDocument();
  });

  it("notes when only the newest rows fit", async () => {
    rows = Array.from({ length: 500 }, (_, index) => ({
      ...ENTRIES[2],
      id: `d-many-${index}`,
    }));
    render(<DownloadsTab />);
    expect(await screen.findByText(/최근 500건까지 보입니다/)).toBeInTheDocument();
  });
});
