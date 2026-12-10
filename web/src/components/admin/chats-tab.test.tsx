import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AdminUserOut } from "@/types/admin";

const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { ChatsTab } = await import("@/components/admin/chats-tab");

const member: AdminUserOut = {
  id: "m1",
  name: "부원",
  nickname: "차덕후",
  email: "m@example.com",
  title: null,
  role: "member",
  status: "active",
  expires_at: null,
  last_seen_at: null,
  must_change_password: false,
  can_edit_pantry: false,
};

const summary = {
  id: "c1",
  title: "보이차 온도",
  status: "active",
  message_count: 2,
  created_at: "2026-12-10T00:00:00Z",
  last_message_at: "2026-12-10T00:00:00Z",
  user: { id: "m1", name: "부원", nickname: "차덕후", role: "member" },
};

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/admin/chats?")) return Response.json({ items: [summary], total: 1 });
    if (url === "/api/admin/chats/c1") {
      return Response.json({
        chat: summary,
        messages: [
          { id: "q", role: "user", content: "보이차 몇 도?", status: "completed", created_at: summary.created_at, route: null, backend: null, model: null, sources: [], attachments: ["bag.png"], rating: null, rating_comment: null },
          { id: "a", role: "assistant", content: "100도입니다", status: "completed", created_at: summary.created_at, route: "knowledge_query", backend: "local", model: "qwen3.5:9b", sources: ["보이차.md"], attachments: [], rating: -1, rating_comment: "95도예요" },
        ],
      });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const listUrls = () =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith("/api/admin/chats?"));

describe("ChatsTab (owner-only chat viewer, 2026-12-10)", () => {
  it("lists chats and filters by person and deleted chats", async () => {
    const user = userEvent.setup();
    render(<ChatsTab users={[member]} />);

    expect(await screen.findByText("보이차 온도")).toBeInTheDocument();
    expect(screen.getByText(/부원 \(차덕후\) · 일반 부원 · 메시지 2개/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("사람"), "m1");
    await user.click(screen.getByLabelText("본인이 지운 대화도 보기"));

    expect(listUrls().at(-1)).toContain("user_id=m1");
    expect(listUrls().at(-1)).toContain("include_deleted=true");
  });

  it("opens a chat read-only with sources, attachments and the 싫어요 reason", async () => {
    const user = userEvent.setup();
    render(<ChatsTab users={[member]} />);

    await user.click(await screen.findByText("보이차 온도"));

    expect(await screen.findByText("보이차 몇 도?")).toBeInTheDocument();
    expect(screen.getByText("100도입니다")).toBeInTheDocument();
    expect(screen.getByText("bag.png")).toBeInTheDocument();
    expect(screen.getByText("근거 자료: 보이차.md")).toBeInTheDocument();
    expect(screen.getByText(/싫어요 이유: .*95도예요/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "목록" }));
    expect(await screen.findByText("보이차 온도")).toBeInTheDocument();
  });
});
