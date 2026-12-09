import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FeedbackItemOut, FeedbackListOut } from "@/types/admin-feedback";

const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { FeedbackTab } = await import("@/components/admin/feedback-tab");

function item(extra: Partial<FeedbackItemOut>): FeedbackItemOut {
  return {
    id: "f1",
    rating: -1,
    comment: null,
    rated_at: new Date().toISOString(),
    rater: { id: "u2", name: "테스터", nickname: null, role: "staff" },
    session_id: "s1",
    message_id: "m1",
    question: "회비 얼마야?",
    answer: "학기당 2만원입니다 [1]",
    answer_status: "completed",
    answered_at: new Date().toISOString(),
    route: "knowledge_query",
    backend: "local",
    model: "qwen3.5:9b",
    sources: ["회비.md"],
    ...extra,
  };
}

const fetchMock = vi.fn();
const urls: string[] = [];

function serve(body: FeedbackListOut) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return Response.json(body);
  });
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  urls.length = 0;
  vi.unstubAllGlobals();
});

describe("FeedbackTab", () => {
  it("starts on 👎 and shows the question, reason chips and the note", async () => {
    serve({
      items: [item({ comment: "[오래된 정보, 틀린 정보] 올해는 3만원" })],
      total: 1,
      thumbs_up: 2,
      thumbs_down: 1,
    });
    render(<FeedbackTab />);

    expect(await screen.findByText("회비 얼마야?")).toBeInTheDocument();
    expect(urls[0]).toContain("rating=down");
    expect(screen.getByText("오래된 정보")).toBeInTheDocument();
    expect(screen.getByText("틀린 정보")).toBeInTheDocument();
    expect(screen.getByText("올해는 3만원")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "싫어요 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "좋아요 2" })).toBeInTheDocument();
  });

  it("shows the sources once the answer is opened", async () => {
    serve({ items: [item({})], total: 1, thumbs_up: 0, thumbs_down: 1 });
    const user = userEvent.setup();
    render(<FeedbackTab />);

    await user.click(await screen.findByRole("button", { name: "답 전체·근거 보기" }));

    expect(screen.getByText("회비.md")).toBeInTheDocument();
  });

  it("asks for every rating when 전체 is picked", async () => {
    serve({ items: [], total: 0, thumbs_up: 0, thumbs_down: 0 });
    const user = userEvent.setup();
    render(<FeedbackTab />);
    await screen.findByText("아직 평가가 없습니다");

    await user.click(screen.getByRole("button", { name: "전체 0" }));

    expect(urls.at(-1)).not.toContain("rating=");
  });
});
