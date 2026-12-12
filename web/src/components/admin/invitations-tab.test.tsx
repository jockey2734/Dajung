import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// Stable router identity, like the real hook — a fresh object per render
// would loop the hooks' escalate→refresh effect chain.
// 실제 훅처럼 안정된 router identity — 렌더마다 새 객체면 훅의
// escalate→refresh 이펙트 체인이 무한 반복된다.
const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { InvitationsTab } = await import("@/components/admin/invitations-tab");

const fetchMock = vi.fn();
let listRows: unknown[] = [];

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/admin/invitations" && init?.method === "POST") {
      return Response.json(
        {
          id: "inv-1",
          code: "PLAINTEXT-CODE-1",
          role: "staff",
          note: null,
          expires_at: "2026-07-20T00:00:00Z",
        },
        { status: 201 },
      );
    }
    if (url === "/api/admin/invitations") {
      return Response.json(listRows);
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  listRows = [];
});

function issueBody(): { role: string; days: number; note: string | null } {
  const issueCall = fetchMock.mock.calls.find(
    ([, init]) => (init as RequestInit | undefined)?.method === "POST",
  );
  expect(issueCall).toBeDefined();
  return JSON.parse(String((issueCall?.[1] as RequestInit).body));
}

describe("InvitationsTab one-time code (webapp-spec S21)", () => {
  it("shows the issued plaintext once — reopening the dialog shows the form, not the code", async () => {
    const user = userEvent.setup();
    render(<InvitationsTab />);

    await user.click(await screen.findByRole("button", { name: "통과번호 발급" }));
    await user.click(screen.getByRole("button", { name: "발급" }));

    expect(await screen.findByText("PLAINTEXT-CODE-1")).toBeInTheDocument();
    expect(screen.getByText(/한 번만 표시됩니다.*카톡·문자로만 전달/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "닫기" }));
    await user.click(screen.getByRole("button", { name: "통과번호 발급" }));

    expect(screen.queryByText("PLAINTEXT-CODE-1")).not.toBeInTheDocument();
    const issuePosts = fetchMock.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === "POST",
    );
    expect(issuePosts).toHaveLength(1);
    // 집행부 is the default role (ADR-034).
    // 기본 역할은 집행부 (ADR-034).
    expect(issueBody().role).toBe("staff");
  });

  it("clamps a negative validity period before issuing", async () => {
    const user = userEvent.setup();
    render(<InvitationsTab />);

    await user.click(await screen.findByRole("button", { name: "통과번호 발급" }));
    const daysInput = screen.getByLabelText("유효 기간 (일)");
    await user.clear(daysInput);
    await user.type(daysInput, "-2");
    await user.click(screen.getByRole("button", { name: "발급" }));
    await screen.findByText("PLAINTEXT-CODE-1");

    const issueCall = fetchMock.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === "POST",
    );
    expect(issueCall).toBeDefined();
    const body = JSON.parse(String((issueCall?.[1] as RequestInit).body));
    expect(body.days).toBe(1);
  });
});

describe("InvitationsTab roles (ADR-034)", () => {
  it("issues a member code and keeps its days within 30", async () => {
    const user = userEvent.setup();
    render(<InvitationsTab />);

    await user.click(await screen.findByRole("button", { name: "통과번호 발급" }));
    await user.selectOptions(screen.getByLabelText("역할"), "member");
    const daysInput = screen.getByLabelText("유효 기간 (일)");
    expect(daysInput).toHaveAttribute("max", "30");
    await user.clear(daysInput);
    await user.type(daysInput, "45");
    await user.click(screen.getByRole("button", { name: "발급" }));
    await screen.findByText("PLAINTEXT-CODE-1");

    expect(issueBody()).toMatchObject({ role: "member", days: 30 });
  });

  it("keeps a 집행부 code within 14 days and says codes are shared", async () => {
    const user = userEvent.setup();
    render(<InvitationsTab />);

    await user.click(await screen.findByRole("button", { name: "통과번호 발급" }));
    expect(screen.getByText(/만료 전까지 여러 명이/)).toBeInTheDocument();
    const daysInput = screen.getByLabelText("유효 기간 (일)");
    expect(daysInput).toHaveAttribute("max", "14");
    await user.clear(daysInput);
    await user.type(daysInput, "20");
    await user.click(screen.getByRole("button", { name: "발급" }));
    await screen.findByText("PLAINTEXT-CODE-1");

    expect(issueBody()).toMatchObject({ role: "staff", days: 14 });
  });

  it("lists each code's role and how many signed up with it", async () => {
    listRows = [
      {
        id: "inv-2",
        role: "member",
        note: "신입 부원",
        expires_at: "2027-01-01T00:00:00Z",
        status: "활성",
        used_at: null,
        signups: 2,
      },
    ];
    render(<InvitationsTab />);

    const table = within(await screen.findByRole("table"));
    expect(table.getByText("신입 부원")).toBeInTheDocument();
    expect(table.getByText("일반 부원")).toBeInTheDocument();
    expect(table.getByText("2명 가입")).toBeInTheDocument();
  });
});

describe("InvitationsTab list (운하 2026-12-13)", () => {
  const active = {
    id: "inv-a",
    role: "member",
    note: "신입 부원",
    expires_at: "2027-01-01T00:00:00Z",
    status: "활성",
    used_at: null,
    signups: 3,
    signup_names: [
      { name: "가나다", nickname: null },
      { name: "라마바", nickname: "차덕후" },
    ],
  };
  const expired = { ...active, id: "inv-b", note: "지난 학기", status: "만료", signups: 0, signup_names: [] };
  const oldSingle = {
    ...active,
    id: "inv-c",
    role: "staff",
    note: "옛 집행부",
    status: "사용됨",
    used_at: "2026-12-05T03:00:00Z",
    signups: 0,
    signup_names: [{ name: "사아자", nickname: null }],
  };

  it("hides used and expired codes until asked, and fades them", async () => {
    listRows = [active, expired, oldSingle];
    const user = userEvent.setup();
    render(<InvitationsTab />);
    const table = () => within(screen.getByRole("table"));
    await screen.findByRole("table");
    expect(table().queryByText("지난 학기")).toBeNull();
    expect(screen.getByText("지난 통과번호 2개 숨김")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /사용됨·만료 숨기기/ }));
    const expiredRow = table().getByText("지난 학기").closest("tr") as HTMLElement;
    expect(expiredRow).toHaveClass("opacity-65");
    expect(within(expiredRow).queryByRole("button", { name: "폐기" })).toBeNull();
    expect(table().getByText(/^1명 · 12월 [56]일$/)).toBeInTheDocument();
  });

  it("lists who signed up on click, and counts deleted accounts", async () => {
    listRows = [active];
    const user = userEvent.setup();
    render(<InvitationsTab />);
    const table = within(await screen.findByRole("table"));
    await user.click(table.getByRole("button", { name: "3명 가입, 가입한 계정 보기" }));
    const list = await screen.findByRole("list", { name: "가입한 계정" });
    expect(within(list).getByText("가나다")).toBeInTheDocument();
    expect(within(list).getByText("라마바 (차덕후)")).toBeInTheDocument();
    expect(screen.getByText("삭제된 계정 1명")).toBeInTheDocument();
  });

  it("shows a plain count when the API sends no names", async () => {
    const { signup_names: _unused, ...bare } = active;
    void _unused;
    listRows = [bare];
    render(<InvitationsTab />);
    const table = within(await screen.findByRole("table"));
    expect(table.getByText("3명 가입")).toBeInTheDocument();
    expect(table.queryByRole("button", { name: /가입한 계정 보기/ })).toBeNull();
  });

  it("says codes show once, and asks before revoking", async () => {
    listRows = [active];
    const user = userEvent.setup();
    render(<InvitationsTab />);
    expect(await screen.findByText(/한 번만 보입니다. 잃어버리면 폐기하고 새로 발급하세요/)).toBeInTheDocument();
    await user.click(within(screen.getByRole("table")).getByRole("button", { name: "폐기" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("기록은 삭제되지 않습니다");
  });
});
