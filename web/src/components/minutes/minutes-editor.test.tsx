import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RoleProvider } from "@/lib/role-context";
import type { Role } from "@/types/admin";
import type { MinutesOut } from "@/types/minutes";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { MinutesEditor } = await import("./minutes-editor");

const DOC: MinutesOut = {
  id: "m1",
  meeting_date: "2027-01-09",
  semester: "2026-2",
  kind: "regular",
  title: "2027-01-09 정기 회의",
  status: "draft",
  agenda: [],
  attendees: [],
  body: { content: [], todos: [], etc: [] },
  version: 1,
  saved_at: "2027-01-09T05:02:00.123456Z",
  saved_by_name: "테스트",
  created_at: "2027-01-09T05:02:00Z",
  updated_at: "2027-01-09T05:02:00Z",
  can_see_source: true,
  finalized_at: null,
  final_outdated: false,
  index_status: null,
  memo: "",
  memo_rev: "rev-0",
};
const ROSTER = {
  semester: "2026-2",
  can_write: true,
  members: [
    { name: "테스트일", department: "회장단", position: "회장" },
    { name: "테스트이", department: "기획부", position: "부장" },
  ],
};

let sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
let answer: (url: string) => Response | null = () => null;

function open(doc: Partial<MinutesOut> = {}, role: Role = "staff") {
  let current = { ...DOC, ...doc };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method) {
        const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        sent.push({ url, method: init.method, body });
        const special = answer(url);
        if (special) return special;
        if (init.method === "DELETE") return new Response(null, { status: 204 });
        current = { ...current, ...body, saved_at: `2027-01-09T05:0${3 + sent.length}:00Z`, memo_rev: `rev-${sent.length}` };
        return Response.json(current);
      }
      return Response.json(url.includes("/roster") ? ROSTER : current);
    }),
  );
  return render(
    <RoleProvider role={role}>
      <MinutesEditor id="m1" />
    </RoleProvider>,
  );
}

const saved = () => waitFor(() => expect(screen.getByText(/^저장됨/)).toBeInTheDocument(), { timeout: 3000 });

beforeEach(() => {
  sent = [];
  answer = () => null;
  push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MinutesEditor", () => {
  it("saves a typed line by itself, with the time it started from", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "내용 더하기" }));
    fireEvent.change(screen.getByRole("textbox", { name: "회의내용 1" }), { target: { value: "모집은 2월" } });
    expect(screen.getByRole("status")).toHaveTextContent("저장 중…");
    await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
    expect(sent[0]).toMatchObject({ url: "/api/minutes/m1", method: "PATCH" });
    expect(sent[0].body).toEqual({
      base_saved_at: DOC.saved_at,
      body: { content: [{ text: "모집은 2월", evidence: null, by_ai: false }], todos: [], etc: [] },
    });
    await saved();
  });

  it("starts a row on Enter, not while a syllable is being composed, and removes an empty one", async () => {
    open({ body: { content: [{ text: "첫 줄", evidence: null, by_ai: false }], todos: [], etc: [] } });
    const first = await screen.findByRole("textbox", { name: "회의내용 1" });
    fireEvent.keyDown(first, { key: "Enter", isComposing: true });
    expect(screen.queryByRole("textbox", { name: "회의내용 2" })).not.toBeInTheDocument();
    fireEvent.keyDown(first, { key: "Enter" });
    const second = await screen.findByRole("textbox", { name: "회의내용 2" });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: "Backspace" });
    expect(screen.queryByRole("textbox", { name: "회의내용 2" })).not.toBeInTheDocument();
    expect(first).toHaveFocus();
  });

  it("splits a pasted list into rows", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "할 일 더하기" }));
    fireEvent.paste(screen.getByRole("textbox", { name: "할 일 1" }), {
      clipboardData: { getData: () => "- 하나\n- 둘\n\n셋" },
    });
    const list = screen.getByRole("list", { name: "할 일" });
    expect(within(list).getAllByRole("textbox").map((box) => (box as HTMLTextAreaElement).value)).toEqual(["하나", "둘", "셋"]);
  });

  it("checks attendance from the roster and shows it in the minutes", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "전원" }));
    expect(screen.getByText("출석 2/2")).toBeInTheDocument();
    expect(screen.getByText("테스트일, 테스트이")).toBeInTheDocument();
    await waitFor(() => expect(sent[0]?.body.attendees).toEqual(ROSTER.members.map(({ name, department, position }) => ({ name, department, position }))), { timeout: 3000 });
  });

  it("keeps an automatic title in step with the date and the kind", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "긴급 회의" }));
    expect(screen.getByRole("textbox", { name: "회의 제목" })).toHaveValue("2027-01-09 긴급 회의");
    fireEvent.change(screen.getByLabelText("회의 날짜"), { target: { value: "2027-03-02" } });
    expect(screen.getByRole("alert")).toHaveTextContent("2026-2학기");
  });

  it("stops saving on a conflict and offers to load again", async () => {
    answer = () =>
      Response.json({ error: { code: "minutes_conflict", message: "그 사이 다른 곳에서 고쳤습니다." } }, { status: 409 });
    open();
    fireEvent.change(await screen.findByRole("textbox", { name: "회의 메모" }), { target: { value: "메모" } });
    expect(await screen.findByRole("button", { name: "새로 불러오기" }, { timeout: 3000 })).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ url: "/api/minutes/m1/source", body: { memo: "메모", base_memo_rev: "rev-0" } });
    fireEvent.change(screen.getByRole("textbox", { name: "회의 메모" }), { target: { value: "메모 더" } });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(sent).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "새로 불러오기" }));
    await saved();
    expect(screen.getByRole("textbox", { name: "회의 메모" })).toHaveValue("");
  });

  it("keeps the text after a failed save and sends it again", async () => {
    answer = () => new Response("bad gateway", { status: 502 });
    open();
    fireEvent.change(await screen.findByRole("textbox", { name: "회의 메모" }), { target: { value: "메모" } });
    const retry = await screen.findByRole("button", { name: "다시 저장" }, { timeout: 3000 });
    answer = () => null;
    fireEvent.click(retry);
    await saved();
    expect(screen.getByRole("textbox", { name: "회의 메모" })).toHaveValue("메모");
    expect(sent).toHaveLength(2);
  });

  it("sends what is left when the page is left before the pause is over", async () => {
    const { unmount } = open();
    fireEvent.change(await screen.findByRole("textbox", { name: "회의 메모" }), { target: { value: "급한 메모" } });
    unmount();
    await waitFor(() => expect(sent[0]?.body.memo).toBe("급한 메모"));
  });

  it("shows no memo box to someone off that semester's roster", async () => {
    open({ can_see_source: false, memo: null, memo_rev: null });
    expect(await screen.findByText(/원문은 2026-2학기 집행부와 운영자만 볼 수 있어요/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "회의 메모" })).not.toBeInTheDocument();
  });

  it("lets only 운영자 and 회장 delete", async () => {
    open();
    await screen.findByText(/^저장됨/);
    expect(screen.queryByRole("button", { name: "회의록 지우기" })).not.toBeInTheDocument();
    cleanup();
    open({}, "president");
    fireEvent.click(await screen.findByRole("button", { name: "회의록 지우기" }));
    fireEvent.click(screen.getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/minutes"));
    expect(sent).toEqual([{ url: "/api/minutes/m1", method: "DELETE", body: {} }]);
  });

  describe("the AI draft", () => {
    // "다과 예산 3만원"
    const evidence = "memo:1742e844";
    const line = { text: "다과 예산은 3만원", evidence, by_ai: true };
    const memo = "신입 모집 시작\n다과 예산 3만원";

    it("asks first when something is written, sends what it started from, and loads the result", async () => {
      let state = "idle";
      answer = (url) => {
        if (!url.endsWith("/draft")) return null;
        state = "running";
        return Response.json({ status: state, message: null }, { status: 202 });
      };
      open({ memo, body: { content: [{ text: "손으로 쓴 줄", evidence: null, by_ai: false }], todos: [], etc: [] } });
      const plain = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (url, init) =>
        String(url).endsWith("/draft") && !init?.method
          ? Response.json({ status: state, message: null })
          : plain(url, init),
      );
      fireEvent.click(await screen.findByRole("button", { name: "초안 쓰기" }));
      expect(sent).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "새 초안 쓰기" }));

      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({
        url: "/api/minutes/m1/draft",
        method: "POST",
        body: { base_saved_at: DOC.saved_at, base_memo_rev: "rev-0" },
      });
      expect(screen.getByText(/초안을 쓰고 있어요/)).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "회의내용 1", hidden: true }).closest("[inert]")).not.toBeNull();

      state = "done";
      await waitFor(() => expect(screen.queryByText(/초안을 쓰고 있어요/)).toBeNull(), { timeout: 4000 });
      expect(screen.getByRole("button", { name: "초안 쓰기" })).toBeEnabled();
    });

    it("says why when the draft fails, and has nothing to read without a memo", async () => {
      open();
      expect(await screen.findByRole("button", { name: "초안 쓰기" })).toBeDisabled();
      cleanup();
      answer = (url) =>
        url.endsWith("/draft")
          ? Response.json({ error: { code: "minutes_draft_busy", message: "다른 초안을 쓰고 있습니다." } }, { status: 409 })
          : null;
      open({ memo });
      fireEvent.click(await screen.findByRole("button", { name: "초안 쓰기" }));
      expect(await screen.findByText("다른 초안을 쓰고 있습니다.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "초안 쓰기" })).toBeEnabled();
    });

    it("marks rows by what backs them, only for people who see the source", async () => {
      const body = {
        content: [
          line,
          { text: "지어낸 줄", evidence: null, by_ai: true },
          { text: "옛 줄", evidence: "memo:deadbeef", by_ai: true },
          { text: "사람이 쓴 줄", evidence: null, by_ai: false },
        ],
        todos: [],
        etc: [],
      };
      open({ memo, body });
      expect(await screen.findByRole("button", { name: "회의내용 1 근거 보기" })).toHaveAttribute("title", "다과 예산 3만원");
      expect(screen.getAllByText("근거 없음")).toHaveLength(1);
      expect(screen.getAllByText("메모가 바뀜")).toHaveLength(1);
      cleanup();
      open({ memo: null, can_see_source: false, body });
      await screen.findByRole("textbox", { name: "회의내용 1" });
      expect(screen.queryByText("근거 없음")).toBeNull();
      expect(screen.queryByRole("button", { name: "초안 쓰기" })).toBeNull();
    });
  });

  it("confirms what is saved, waits for search, and offers Word and PDF", async () => {
    let indexed: MinutesOut["index_status"] = "pending";
    const rows = { content: [{ text: "첫 줄", evidence: null, by_ai: false }], todos: [], etc: [] };
    const final = { ...DOC, body: rows, status: "final" as const, finalized_at: "2027-01-10T01:00:00Z" };
    answer = (url) => (url.endsWith("/final") ? Response.json({ ...final, index_status: "pending" }) : null);
    open({ body: rows });
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      !init?.method && url === "/api/minutes/m1" && sent.length > 0
        ? Promise.resolve(Response.json({ ...final, title: "다른 제목", index_status: indexed }))
        : plain(url, init),
    );
    fireEvent.click(await screen.findByRole("button", { name: "확정" }));
    expect(await screen.findByText(/답변 반영 중/)).toBeInTheDocument();
    expect(sent).toEqual([
      { url: "/api/minutes/m1/final", method: "POST", body: { base_saved_at: DOC.saved_at } },
    ]);
    expect(screen.getByText(/1월 10일 10:00 확정/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Word" })).toHaveAttribute("href", "/api/minutes/m1/files/docx");
    expect(screen.getByRole("link", { name: "PDF" })).toHaveAttribute("href", "/api/minutes/m1/files/pdf");
    expect(screen.queryByRole("button", { name: "확정" })).not.toBeInTheDocument();
    indexed = "done";
    expect(await screen.findByText(/답변에 반영됨/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText("다른 제목")).not.toBeInTheDocument();
  }, 10_000);

  it("asks for 확정 again after an edit, and cannot confirm an empty meeting", async () => {
    const view = open();
    expect(await screen.findByRole("button", { name: "확정" })).toBeDisabled();
    view.unmount();
    open({
      body: { content: [{ text: "첫 줄", evidence: null, by_ai: false }], todos: [], etc: [] },
      status: "final",
      finalized_at: "2027-01-10T01:00:00Z",
      final_outdated: true,
      index_status: "done",
    });
    expect(await screen.findByRole("button", { name: "확정" })).toBeEnabled();
    expect(screen.getByText(/확정한 뒤에 고친 내용이 있어요/)).toBeInTheDocument();
  });
});
