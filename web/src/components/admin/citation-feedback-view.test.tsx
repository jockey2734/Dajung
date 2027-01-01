import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CitationFeedbackListOut, FeedbackListOut } from "@/types/admin-feedback";
import type { FileEntry } from "@/types/files";

const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { CitationFeedbackView } = await import("@/components/admin/citation-feedback-view");
const { FeedbackTab } = await import("@/components/admin/feedback-tab");

const FILE: FileEntry = {
  doc_id: "d1",
  source_file: "회비.md",
  doc_type: "note",
  semester: "2026-1",
  restricted: false,
  chunk_count: 2,
  curated: true,
};

const DATA: CitationFeedbackListOut = {
  total: 2,
  groups: [
    {
      source_file: "회비.md",
      count: 2,
      entries: [
        {
          id: "cf2",
          marker: 2,
          source_file: "회비.md",
          locator: "p.3",
          category: "규칙",
          semester: "2026-1",
          snippet: "계좌 안내",
          marked_at: new Date().toISOString(),
          rater: { id: "u2", name: "테스터", nickname: null, role: "staff" },
          session_id: "s1",
          message_id: "m1",
          question: "회비 계좌 알려줘",
          answer: "계좌는 아래와 같습니다 [2]",
        },
        {
          id: "cf1",
          marker: 1,
          source_file: "회비.md",
          locator: "2절",
          category: "규칙",
          semester: "2026-1",
          snippet: "학기당 2만원",
          marked_at: new Date().toISOString(),
          rater: { id: "u3", name: "부원", nickname: null, role: "member" },
          session_id: "s2",
          message_id: "m2",
          question: "회비 얼마야?",
          answer: "학기당 2만원입니다 [1]",
        },
      ],
    },
  ],
};

const fetchMock = vi.fn();

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CitationFeedbackView", () => {
  it("groups marks by source file with locator, snippet, rater and fix link", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(DATA));

    render(<CitationFeedbackView files={new Map([["회비.md", FILE]])} />);

    expect(await screen.findByRole("heading", { name: "회비.md" })).toBeInTheDocument();
    expect(screen.getByText("2건")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /노트 수정하기/ })).toHaveAttribute(
      "href",
      "/files/notes/d1",
    );
    const entries = screen.getAllByRole("listitem");
    expect(within(entries[1]).getByText("[2]")).toBeInTheDocument();
    expect(within(entries[1]).getByText("3쪽")).toBeInTheDocument();
    expect(within(entries[1]).getByText("계좌 안내")).toBeInTheDocument();
    expect(within(entries[1]).getByText(/테스터 · 집행부/)).toBeInTheDocument();
    expect(within(entries[1]).getByText("회비 계좌 알려줘")).toBeInTheDocument();
    expect(within(entries[1]).getByText("계좌는 아래와 같습니다")).toBeInTheDocument();
  });

  it("shows an empty state when nothing is marked", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ groups: [], total: 0 } as CitationFeedbackListOut));

    render(<CitationFeedbackView files={new Map()} />);

    expect(await screen.findByText("아직 표시된 근거가 없습니다")).toBeInTheDocument();
  });

  it("shows an error when the request fails", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));

    render(<CitationFeedbackView files={new Map()} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("근거 신고를 불러오지 못했습니다.");
  });
});

describe("FeedbackTab 근거 신고 view", () => {
  it("switches from answer ratings to citation reports and loads the new endpoint", async () => {
    const emptyFeedback: FeedbackListOut = { items: [], total: 0, thumbs_up: 0, thumbs_down: 0 };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/files") return Response.json({ files: [] });
      if (url === "/api/admin/feedback/citations") return Response.json(DATA);
      if (url.startsWith("/api/admin/feedback")) return Response.json(emptyFeedback);
      return Response.json({});
    });
    const user = userEvent.setup();
    render(<FeedbackTab />);

    await user.click(screen.getByRole("button", { name: "근거 신고" }));

    expect(await screen.findByRole("heading", { name: "회비.md" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "근거 신고" })).toHaveAttribute("aria-pressed", "true");
    expect(fetchMock.mock.calls.some(([url]) => String(url) === "/api/admin/feedback/citations")).toBe(true);
  });
});
