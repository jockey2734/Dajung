import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { QuotaOverviewOut, QuotaUserOut } from "@/types/admin";

const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { QuotaTab } = await import("@/components/admin/quota-tab");

function row(extra: Partial<QuotaUserOut>): QuotaUserOut {
  return {
    user_id: "u-member",
    name: "부원",
    nickname: null,
    role: "member",
    status: "active",
    used_today: 2,
    limit: 5,
    remaining: 3,
    source: "role",
    unlimited: false,
    daily_limit_override: null,
    ...extra,
  };
}

const OWNER = row({
  user_id: "u-owner",
  name: "관리자",
  role: "owner",
  used_today: 9,
  limit: null,
  remaining: null,
  source: "unlimited",
});
const MEMBER = row({});
const STAFF = row({
  user_id: "u-staff",
  name: "집행",
  role: "staff",
  used_today: 7,
  limit: 7,
  remaining: 0,
  source: "custom",
  daily_limit_override: 7,
});

const ON: QuotaOverviewOut = {
  limits_enabled: true,
  reset_all_at: null,
  users: [OWNER, STAFF, MEMBER],
};

const fetchMock = vi.fn();

type Call = { url: string; method: string; body: unknown };

function calls(): Call[] {
  return fetchMock.mock.calls.map((args) => {
    const [url, init] = args as [string, RequestInit | undefined];
    return {
      url,
      method: init?.method ?? "GET",
      body: init?.body ? (JSON.parse(String(init.body)) as unknown) : null,
    };
  });
}

// Every call answers with `next` (the overview after the change), the first GET with ON.
// 모든 호출은 `next`(변경 뒤 현황)로, 첫 GET은 ON으로 답한다.
function serve(next: QuotaOverviewOut = ON, failure?: { status: number; message: string }) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/admin/quota")) throw new Error(`unexpected ${url}`);
    if ((init?.method ?? "GET") === "GET") return Response.json(fetchMock.mock.calls.length === 1 ? ON : next);
    if (failure) {
      return Response.json(
        { error: { code: "quota_invalid", message: failure.message } },
        { status: failure.status },
      );
    }
    return Response.json(next);
  });
}

function rowOf(name: string) {
  return screen.getByRole("row", { name: new RegExp(name) });
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("QuotaTab", () => {
  it("lists each account with today's use, its limit and where the limit comes from", async () => {
    serve();
    render(<QuotaTab />);
    const member = await screen.findByRole("row", { name: /부원/ });
    expect(within(member).getByText("2 / 5")).toBeInTheDocument();
    expect(within(member).getByText("역할 기본 (5회)")).toBeInTheDocument();
    expect(within(rowOf("집행")).getByText("개별 설정 (7회)")).toBeInTheDocument();
    expect(within(rowOf("집행")).getByText("한도 도달")).toBeInTheDocument();
    const owner = rowOf("관리자");
    expect(within(owner).getByText("무제한")).toBeInTheDocument();
    expect(within(owner).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("한도 적용 중")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "전체 한도" })).toHaveAttribute("aria-checked", "true");
  });

  it("turns limits off for everyone", async () => {
    const off: QuotaOverviewOut = {
      ...ON,
      limits_enabled: false,
      users: ON.users.map((u) => ({ ...u, limit: null, remaining: null, source: "global_off" })),
    };
    serve(off);
    const user = userEvent.setup();
    render(<QuotaTab />);
    await user.click(await screen.findByRole("switch", { name: "전체 한도" }));
    expect(calls().at(-1)).toEqual({
      url: "/api/admin/quota/settings",
      method: "PATCH",
      body: { limits_enabled: false },
    });
    expect(await screen.findByText("한도 꺼짐")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "전체 한도" })).toHaveAttribute("aria-checked", "false");
    expect(within(rowOf("부원")).getByText("전체 해제")).toBeInTheDocument();
  });

  it("resets everyone only after confirming", async () => {
    serve();
    const user = userEvent.setup();
    render(<QuotaTab />);
    await user.click(await screen.findByRole("button", { name: "모두 초기화" }));
    const dialog = await screen.findByRole("dialog");
    expect(calls()).toHaveLength(1);
    await user.click(within(dialog).getByRole("button", { name: "초기화" }));
    expect(calls().at(-1)).toMatchObject({ url: "/api/admin/quota/reset", method: "POST" });
  });

  it("resets one account", async () => {
    serve();
    const user = userEvent.setup();
    render(<QuotaTab />);
    await user.click(within(await screen.findByRole("row", { name: /부원/ })).getByRole("button", { name: "초기화" }));
    expect(calls().at(-1)).toMatchObject({
      url: "/api/admin/quota/users/u-member/reset",
      method: "POST",
    });
  });

  it("gives an account its own number, kept within 1 to 999", async () => {
    serve();
    const user = userEvent.setup();
    render(<QuotaTab />);
    await user.click(within(await screen.findByRole("row", { name: /부원/ })).getByRole("button", { name: "한도 설정" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByLabelText("직접 정하기"));
    const input = within(dialog).getByLabelText("하루 질문 수");
    await user.type(input, "0");
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    await user.clear(input);
    await user.type(input, "7");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(calls().at(-1)).toEqual({
      url: "/api/admin/quota/users/u-member",
      method: "PATCH",
      body: { unlimited: false, daily_limit: 7 },
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens the dialog on the account's current setting and can lift the limit", async () => {
    serve();
    const user = userEvent.setup();
    render(<QuotaTab />);
    await user.click(within(await screen.findByRole("row", { name: /집행/ })).getByRole("button", { name: "한도 설정" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("직접 정하기")).toBeChecked();
    expect(within(dialog).getByLabelText("하루 질문 수")).toHaveValue(7);
    await user.click(within(dialog).getByLabelText("무제한"));
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(calls().at(-1)?.body).toEqual({ unlimited: true, daily_limit: null });
  });

  it("reloads the counts on 새로고침", async () => {
    serve();
    const user = userEvent.setup();
    render(<QuotaTab />);
    await user.click(await screen.findByRole("button", { name: "새로고침" }));
    expect(calls().filter((c) => c.method === "GET")).toHaveLength(2);
  });

  it("shows the server's message when a change is refused", async () => {
    serve(ON, { status: 422, message: "owner 계정은 질문 한도가 없습니다." });
    const user = userEvent.setup();
    render(<QuotaTab />);
    await user.click(within(await screen.findByRole("row", { name: /부원/ })).getByRole("button", { name: "초기화" }));
    expect(await screen.findByText("owner 계정은 질문 한도가 없습니다.")).toBeInTheDocument();
  });

  it("says so when the counts cannot be loaded", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: "boom", message: "x" } }, { status: 500 }),
    );
    render(<QuotaTab />);
    expect(await screen.findByText("질문 한도를 불러오지 못했습니다.")).toBeInTheDocument();
  });

  it("shows role defaults read-only and colours the use bar (2026-12-13)", async () => {
    const near = row({ user_id: "u-near", name: "거의", used_today: 4 });
    serve({
      ...ON,
      users: [OWNER, STAFF, MEMBER, near],
      role_limits: { owner: null, president: null, staff: 20, member: 5 },
    });
    fetchMock.mockImplementationOnce(async () =>
      Response.json({
        ...ON,
        users: [OWNER, STAFF, MEMBER, near],
        role_limits: { owner: null, president: null, staff: 20, member: 5 },
      }),
    );
    render(<QuotaTab />);
    expect(await screen.findByText("역할별 기본 한도")).toBeInTheDocument();
    expect(screen.getByText("회장·운영자").parentElement).toHaveTextContent("회장·운영자무제한");
    expect(screen.getByText("· 서버 설정에서 바꿉니다")).toBeInTheDocument();
    const level = (name: string) => within(rowOf(name)).getByRole("meter").getAttribute("data-level");
    expect(level("^부원")).toBe("ok");
    expect(level("거의")).toBe("warn");
    expect(level("집행")).toBe("full");
    expect(within(rowOf("관리자")).queryByRole("meter")).toBeNull();
    expect(within(rowOf("^부원")).getByRole("button", { name: "초기화" })).toBeEnabled();
  });

  it("hides the defaults strip until the API sends them", async () => {
    serve();
    render(<QuotaTab />);
    await screen.findByText("한도 적용 중");
    expect(screen.queryByText("역할별 기본 한도")).toBeNull();
  });
});
