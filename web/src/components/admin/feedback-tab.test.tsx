import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FeedbackCitationOut, FeedbackItemOut, FeedbackListOut } from "@/types/admin-feedback";
import type { FileEntry } from "@/types/files";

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

const puts: { url: string; body: unknown }[] = [];

function serve(body: FeedbackListOut, files: Partial<FileEntry>[] = []) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/files") return Response.json({ files });
    if (init?.method === "PUT") {
      const sent = JSON.parse(String(init.body)) as { resolved: boolean };
      puts.push({ url, body: sent });
      return Response.json({ id: "f1", resolved_at: sent.resolved ? "2026-12-13T00:00:00Z" : null });
    }
    urls.push(url);
    return Response.json(body);
  });
}

function cite(extra: Partial<FeedbackCitationOut>): FeedbackCitationOut {
  return {
    kind: "doc",
    marker: 1,
    source_file: "회비.md",
    locator: null,
    category: null,
    semester: null,
    snippet: "학기당 2만원",
    title: null,
    url: null,
    ...extra,
  };
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  urls.length = 0;
  puts.length = 0;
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
    // Words, not 👍·👎 emoji (운하 2026-12-18).
    // 👍·👎 이모지 대신 말로 (운하 2026-12-18).
    expect(screen.getByText("답에 좋아요나 싫어요가 눌리면 여기에 모입니다.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "전체 0" }));

    expect(urls.at(-1)).not.toContain("rating=");
  });
});

describe("FeedbackTab polish (운하 2026-12-13)", () => {
  const md = "### 회비\n\n**학기당 2만원**입니다 [1].\n\n- 현재 정보 [2]\n- 녹차 [3]";
  const citations = [
    cite({ marker: 1, source_file: "회비.md", locator: "2절" }),
    cite({ marker: 2, source_file: "현재_정보.md" }),
    cite({ marker: 3, source_file: "녹차.md" }),
  ];

  it("previews plain text, then renders the answer as chat does with its sources", async () => {
    serve(
      { items: [item({ answer: md, citations, resolved_at: null })], total: 1, thumbs_up: 0, thumbs_down: 1, unresolved_down: 1 },
      [{ doc_id: "n-1", source_file: "녹차.md", curated: true }],
    );
    const user = userEvent.setup();
    render(<FeedbackTab />);

    const preview = await screen.findByText(/^회비 학기당 2만원입니다\./);
    expect(preview.textContent).not.toMatch(/[#*]|\[1\]/);
    await user.click(screen.getByRole("button", { name: "답 전체·근거 보기" }));

    expect(screen.getByRole("heading", { name: "회비" })).toBeInTheDocument();
    expect(screen.getByText("학기당 2만원").tagName).toBe("STRONG");
    expect(screen.getByRole("button", { name: "[1]" })).toBeInTheDocument();
    const box = within(screen.getByRole("region", { name: "참조된 근거 자료" }));
    expect(box.getByText("2절")).toBeInTheDocument();
    expect(box.getByRole("link", { name: "자료에서 보기 →" })).toHaveAttribute("href", "/files?q=%ED%9A%8C%EB%B9%84.md");
    expect(box.getByRole("link", { name: "현재 정보 수정하기 →" })).toHaveAttribute("href", "/info");
    expect(box.getByRole("link", { name: "노트 수정하기 →" })).toHaveAttribute("href", "/files/notes/n-1");
    expect(screen.getByRole("button", { name: "접기" })).toHaveAttribute("aria-expanded", "true");
  });

  it("marks a 👎 as 반영 완료 and back, and reports the 미처리 count", async () => {
    serve({ items: [item({ resolved_at: null })], total: 1, thumbs_up: 0, thumbs_down: 1, unresolved_down: 3 });
    const counts: number[] = [];
    const user = userEvent.setup();
    render(<FeedbackTab onUnresolvedChange={(n) => counts.push(n)} />);

    await user.click(await screen.findByRole("button", { name: "미처리" }));
    expect(await screen.findByRole("button", { name: "반영 완료" })).toHaveAttribute("aria-pressed", "true");
    expect(puts).toEqual([{ url: "/api/admin/feedback/f1/resolved", body: { resolved: true } }]);
    expect(counts).toEqual([3, 2]);

    await user.click(screen.getByRole("button", { name: "반영 완료" }));
    expect(await screen.findByRole("button", { name: "미처리" })).toBeInTheDocument();
    expect(counts.at(-1)).toBe(3);
  });

  it("asks only for 미처리 when the switch is on, and hides it on 👍", async () => {
    serve({ items: [], total: 0, thumbs_up: 1, thumbs_down: 2, unresolved_down: 0 });
    const user = userEvent.setup();
    render(<FeedbackTab />);

    await user.click(await screen.findByRole("checkbox", { name: /미처리만 보기/ }));
    expect(urls.at(-1)).toContain("unresolved=true");
    expect(await screen.findByText("미처리 피드백이 없습니다")).toBeInTheDocument();
    expect(screen.getByText("싫어요를 받은 답을 모두 살펴봤습니다.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "좋아요 1" }));
    expect(screen.queryByRole("checkbox", { name: /미처리만 보기/ })).toBeNull();
    expect(urls.at(-1)).not.toContain("unresolved");
  });

  it("gives 👍 cards and answers from the older API no 미처리 toggle", async () => {
    serve({
      items: [item({ id: "f2", rating: 1, resolved_at: null }), item({ id: "f3" })],
      total: 2,
      thumbs_up: 1,
      thumbs_down: 1,
    });
    render(<FeedbackTab />);
    await screen.findAllByText("회비 얼마야?");

    expect(screen.queryByRole("button", { name: "미처리" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /미처리만 보기/ })).toBeNull();
  });
});
