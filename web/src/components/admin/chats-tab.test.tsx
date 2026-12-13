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
    if (url.startsWith("/api/admin/chats?")) {
      const deleted = url.includes("include_deleted=true");
      const items = deleted ? [summary, { ...summary, id: "d1", title: "지운 대화", status: "deleted" }] : [summary];
      return Response.json({ items: url.includes("q=%EC%97%86%EC%9D%8C") ? [] : items, total: items.length });
    }
    if (url === "/api/admin/chats/c1") {
      return Response.json({
        chat: summary,
        messages: [
          { id: "q", role: "user", content: "보이차 몇 도?", status: "completed", created_at: summary.created_at, route: null, backend: null, model: null, sources: [], attachments: ["bag.png"], rating: null, rating_comment: null },
          { id: "a", role: "assistant", content: "## 우리기\n\n- **100도**입니다 [1]", status: "completed", created_at: summary.created_at, route: "knowledge_query", backend: "local", model: "qwen3.5:9b", sources: ["보이차.md", "온도표.xlsx"], citations: [{ kind: "doc", marker: 1, source_file: "보이차.md", locator: "p.1", category: "지식", semester: null, snippet: "", title: null, url: null }], attachments: [], rating: -1, rating_comment: "95도예요" },
          { id: "f", role: "assistant", content: "자료 목록", status: "completed", created_at: summary.created_at, route: "knowledge_query", backend: "local", model: "none", sources: [], attachments: [], rating: null, rating_comment: null },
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
    expect(screen.getByRole("heading", { name: "우리기" })).toBeInTheDocument();
    expect(screen.getByText("100도").tagName).toBe("STRONG");
    expect(screen.queryByText(/##|\*\*/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1/ })).toBeInTheDocument();
    expect(screen.getByText("qwen3.5:9b").tagName).toBe("CODE");
    expect(screen.queryByText("none")).not.toBeInTheDocument();
    expect(screen.getByText("bag.png")).toBeInTheDocument();
    const sources = screen.getByRole("list", { name: "근거 자료" });
    expect([...sources.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "보이차.md",
      "온도표.xlsx",
    ]);
    expect(screen.getByText(/싫어요 이유: .*95도예요/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "목록" }));
    expect(await screen.findByText("보이차 온도")).toBeInTheDocument();
  });

  it("searches on the server after a pause and filters by model", async () => {
    const user = userEvent.setup();
    render(<ChatsTab users={[member]} />);
    await screen.findByText("보이차 온도");

    await user.type(screen.getByLabelText("대화 검색"), "  없음 ");
    expect(await screen.findByText("맞는 대화가 없습니다")).toBeInTheDocument();
    const searches = listUrls().filter((url) => url.includes("q="));
    expect(searches).toHaveLength(1);
    expect(searches[0]).toContain(`q=${encodeURIComponent("없음")}`);

    await user.selectOptions(screen.getByLabelText("답한 모델"), "paid");
    expect(listUrls().at(-1)).toContain("model=paid");
  });

  it("marks chats their owner deleted with a muted 삭제됨 pill", async () => {
    const user = userEvent.setup();
    render(<ChatsTab users={[member]} />);
    await screen.findByText("보이차 온도");
    expect(screen.queryByText("삭제됨")).not.toBeInTheDocument();

    await user.click(screen.getByLabelText("본인이 지운 대화도 보기"));

    expect(await screen.findByText("삭제됨")).toBeInTheDocument();
    expect(screen.getByText("2개 대화")).toBeInTheDocument();
  });
});
