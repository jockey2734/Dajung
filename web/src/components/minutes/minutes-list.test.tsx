import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { MinutesListItem } from "@/types/minutes";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { MinutesList } = await import("./minutes-list");

const ITEM: MinutesListItem = {
  id: "m1",
  meeting_date: "2027-01-09",
  semester: "2026-2",
  kind: "regular",
  title: "2027-01-09 정기 회의",
  status: "draft",
  attendee_count: 6,
  todo_total: 4,
  todo_done: 1,
  updated_at: "2027-01-09T05:02:00Z",
};

function serve(items: MinutesListItem[], canWrite = true, created?: Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return created ?? Response.json({ id: "new" }, { status: 201 });
    if (url.includes("/roster")) return Response.json({ semester: "2026-2", can_write: canWrite, members: [] });
    return Response.json(items);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
});

describe("MinutesList", () => {
  it("groups meetings by semester and links each one", async () => {
    serve([ITEM, { ...ITEM, id: "m0", semester: "2026-1", meeting_date: "2026-06-12", title: "인수인계", status: "final" }]);
    render(<MinutesList />);
    const link = await screen.findByRole("link", { name: /정기 회의/ });
    expect(link).toHaveAttribute("href", "/minutes/m1");
    expect(link).toHaveTextContent("01.09 (토)");
    expect(link).toHaveTextContent("할 일 1/4");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["2026-2학기", "2026-1학기"]);
  });

  it("says so when the account is not linked on this semester's roster", async () => {
    serve([], false);
    render(<MinutesList />);
    expect(await screen.findByText(/명단에 이 계정이 연결되지 않아서/)).toBeInTheDocument();
    expect(screen.getByText("아직 회의록이 없어요")).toBeInTheDocument();
  });

  it("makes a meeting and opens it, or shows why not", async () => {
    const fetchMock = serve([]);
    render(<MinutesList />);
    fireEvent.click(screen.getByRole("button", { name: "회의록 쓰기" }));
    fireEvent.change(screen.getByLabelText("회의 날짜"), { target: { value: "2027-01-09" } });
    fireEvent.click(screen.getByRole("button", { name: "긴급 회의" }));
    fireEvent.click(screen.getByRole("button", { name: "쓰기 시작" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/minutes/new"));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ meeting_date: "2027-01-09", kind: "urgent" });
    cleanup();

    serve([], false, Response.json({ error: { message: "명단에 없습니다." } }, { status: 403 }));
    render(<MinutesList />);
    fireEvent.click(screen.getByRole("button", { name: "회의록 쓰기" }));
    fireEvent.click(screen.getByRole("button", { name: "쓰기 시작" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("명단에 없습니다.");
  });
});
