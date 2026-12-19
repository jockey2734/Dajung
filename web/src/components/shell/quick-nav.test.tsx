import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const nav = vi.hoisted(() => ({ push: vi.fn(), pathname: "/chat" }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => nav.pathname,
}));

const { QuickNav } = await import("@/components/shell/quick-nav");

function jsonResponse(body: unknown): Promise<Response> {
  return Promise.resolve({ ok: true, json: async () => body } as Response);
}

const SESSIONS = {
  sessions: [
    { id: "s1", title: "첫 대화" },
    { id: "s2", title: "대홍포 이야기" },
    { id: "s3", title: "세 번째 대화" },
    { id: "s4", title: "네 번째 대화" },
    { id: "s5", title: "다섯 번째 대화" },
    { id: "s6", title: "여섯 번째 대화" },
    { id: "s7", title: "일곱 번째 대화" },
  ],
};

let pantryShouldFail = false;

function installFetch() {
  const fetchMock = vi.fn((url: string) => {
    if (url === "/api/sessions") return jsonResponse(SESSIONS);
    if (url === "/api/pantry") {
      if (pantryShouldFail) return Promise.reject(new Error("network"));
      return jsonResponse({ items: [{ id: "p1", name: "테스트 찻잎", remaining_pct: 50 }] });
    }
    if (url === "/api/activities/semesters") {
      return jsonResponse({ semesters: ["2026-2"], current: "2026-2" });
    }
    if (url.startsWith("/api/activities?semester=")) {
      return jsonResponse({
        activities: [{ id: "a1", title: "가을 모임", semester: "2026-2", kind: "MT" }],
      });
    }
    if (url.startsWith("/api/pantry")) return jsonResponse({ items: [] });
    return Promise.resolve({ ok: false, status: 404, json: async () => ({}) } as Response);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function openWithShortcut() {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  return screen.getByRole("combobox", { name: "빠른 이동 검색" });
}

beforeEach(() => {
  pantryShouldFail = false;
  nav.push.mockClear();
  nav.pathname = "/chat";
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("QuickNav", () => {
  it("opens with Ctrl+K and lists pages and data for a normal member", async () => {
    render(<QuickNav role="member" />);
    openWithShortcut();

    const pages = screen.getByRole("group", { name: "페이지" });
    expect(within(pages).getByRole("option", { name: "채팅" })).toBeInTheDocument();
    expect(within(pages).queryByRole("option", { name: "자료" })).not.toBeInTheDocument();
    expect(within(pages).queryByRole("option", { name: "관리자" })).not.toBeInTheDocument();

    expect(await screen.findByRole("option", { name: "첫 대화" })).toBeInTheDocument();
    expect(await screen.findByRole("option", { name: /테스트 찻잎/ })).toBeInTheDocument();
    expect(await screen.findByRole("option", { name: /가을 모임/ })).toBeInTheDocument();
  });

  it("opens from the phone search button", async () => {
    render(<QuickNav role="staff" />);
    fireEvent.click(screen.getByRole("button", { name: "빠른 이동" }));
    expect(await screen.findByRole("combobox", { name: "빠른 이동 검색" })).toBeInTheDocument();
  });

  it("shows 관리자 only to owner and president", async () => {
    render(<QuickNav role="staff" />);
    openWithShortcut();
    const pages = screen.getByRole("group", { name: "페이지" });
    expect(within(pages).getByRole("option", { name: "자료" })).toBeInTheDocument();
    expect(within(pages).queryByRole("option", { name: "관리자" })).not.toBeInTheDocument();
    cleanup();

    render(<QuickNav role="owner" />);
    openWithShortcut();
    expect(
      within(screen.getByRole("group", { name: "페이지" })).getByRole("option", { name: "관리자" }),
    ).toBeInTheDocument();
  });

  it("caps each data group at five rows", async () => {
    render(<QuickNav role="staff" />);
    openWithShortcut();
    const group = await screen.findByRole("group", { name: "내 대화" });
    await waitFor(() => expect(within(group).getAllByRole("option")).toHaveLength(5));
    expect(within(group).queryByRole("option", { name: "여섯 번째 대화" })).not.toBeInTheDocument();
  });

  it("filters all groups by the typed text", async () => {
    render(<QuickNav role="staff" />);
    const input = openWithShortcut();
    await screen.findByRole("option", { name: "첫 대화" });

    fireEvent.change(input, { target: { value: "가을" } });
    expect(screen.getByRole("option", { name: /가을 모임/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "첫 대화" })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "없는말" } });
    expect(screen.getByText("찾는 것이 없습니다.")).toBeInTheDocument();
  });

  it("moves with the arrow keys and opens the highlighted row with Enter", async () => {
    render(<QuickNav role="staff" />);
    const input = openWithShortcut();
    await screen.findByRole("option", { name: "첫 대화" });

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(nav.push).toHaveBeenCalledWith("/pantry");
  });

  it("asks the open chat tab to switch sessions and remembers the chosen one", async () => {
    const listener = vi.fn();
    window.addEventListener("dajung:open-session", listener);
    render(<QuickNav role="staff" />);
    openWithShortcut();

    fireEvent.click(await screen.findByRole("option", { name: "첫 대화" }));
    expect(window.sessionStorage.getItem("dajung.activeSession")).toBe("s1");
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0][0] as CustomEvent<string>).detail).toBe("s1");
    expect(nav.push).not.toHaveBeenCalled();
    window.removeEventListener("dajung:open-session", listener);
  });

  it("goes to 채팅 from another page when a session is picked", async () => {
    nav.pathname = "/pantry";
    render(<QuickNav role="staff" />);
    openWithShortcut();

    fireEvent.click(await screen.findByRole("option", { name: "첫 대화" }));
    expect(nav.push).toHaveBeenCalledWith("/chat");
  });

  it("goes to the pantry item and activity anchors", async () => {
    render(<QuickNav role="staff" />);
    openWithShortcut();
    fireEvent.click(await screen.findByRole("option", { name: /테스트 찻잎/ }));
    expect(nav.push).toHaveBeenCalledWith("/pantry#pantry-item-p1");

    nav.push.mockClear();
    openWithShortcut();
    fireEvent.click(await screen.findByRole("option", { name: /가을 모임/ }));
    expect(nav.push).toHaveBeenCalledWith("/activities?semester=2026-2#activity-a1");
  });

  it("keeps the other groups when one group fails to load", async () => {
    pantryShouldFail = true;
    render(<QuickNav role="staff" />);
    openWithShortcut();

    const pantryGroup = await screen.findByRole("group", { name: "찻장 항목" });
    expect(await within(pantryGroup).findByText("불러오지 못했습니다.")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "내 대화" })).getByRole("option", { name: "첫 대화" })).toBeInTheDocument();
  });
});
