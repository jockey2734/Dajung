import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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

    expect(await screen.findByText("신입 부원")).toBeInTheDocument();
    expect(screen.getByText("일반 부원")).toBeInTheDocument();
    expect(screen.getByText("2명")).toBeInTheDocument();
  });
});
