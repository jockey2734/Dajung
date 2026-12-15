import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NoteOut, NoteVersionSummary } from "@/types/notes";

const { NoteEditor } = await import("@/components/notes/note-editor");

const AT = "2026-12-09T03:00:00+00:00";
const URL = "/api/notes/d1";

const NOTE: NoteOut = {
  doc_id: "d1",
  folder: "tea",
  name: "녹차_우리기",
  semester: "2026-1",
  body: "# 녹차\n70도에서 우린다.",
  content_hash: "h1",
  restricted: false,
  saved_at: null,
  saved_by_name: null,
  index_status: null,
  can_edit: true,
  can_restore: false,
  can_hide: false,
  can_see_hidden: false,
};

const fetchMock = vi.fn();
type Route = (init?: RequestInit) => Response | Promise<Response>;

function serve(routes: Record<string, Route>) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected ${key}`);
    return route(init);
  });
}

function bodiesOf(method: string): Record<string, unknown>[] {
  return fetchMock.mock.calls
    .filter((args) => (args[1] as RequestInit | undefined)?.method === method)
    .map((args) => JSON.parse(String((args[1] as RequestInit).body ?? "{}")) as never);
}

function version(id: string, extra: Partial<NoteVersionSummary> = {}): NoteVersionSummary {
  return {
    version_id: id,
    saved_at: AT,
    saved_by_name: "총무",
    kind: "save",
    restored_from: null,
    hidden: false,
    ...extra,
  };
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("NoteEditor", () => {
  it("shows research notes read-only when the viewer may not edit them", async () => {
    // Tea, coffee and equipment notes change only through the owner (ADR-036, 2026-12-16).
    // 차·커피·다구 노트는 owner만 고친다 (ADR-036, 2026-12-16).
    serve({ [`GET ${URL}`]: () => Response.json({ ...NOTE, can_edit: false }) });
    render(<NoteEditor docId="d1" />);
    expect(await screen.findByText("연구 노트 · 읽기 전용")).toBeInTheDocument();
    expect(screen.getByText(/운하만 고칠 수 있습니다/)).toBeInTheDocument();
    expect(screen.getByText("70도에서 우린다.")).toBeInTheDocument();
    expect(screen.getByText("학기 2026-1")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "편집" })).not.toBeInTheDocument();
    expect(screen.queryByText(/개인정보는 적지 마세요/)).not.toBeInTheDocument();
  });

  it("shows the note body, folder and a server-original status", async () => {
    serve({ [`GET ${URL}`]: () => Response.json(NOTE) });
    render(<NoteEditor docId="d1" />);
    expect(await screen.findByRole("heading", { name: "녹차 우리기" })).toBeInTheDocument();
    expect(screen.getByLabelText("노트 본문")).toHaveValue(NOTE.body);
    expect(screen.getByLabelText("학기")).toHaveValue("2026-1");
    expect(screen.getByText(/정리 자료 · 차/)).toBeInTheDocument();
    expect(screen.getByText(/서버 원본/)).toBeInTheDocument();
    expect(screen.getByText(/개인정보는 적지 마세요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("saves with the hash it started from and shows the re-index status", async () => {
    const user = userEvent.setup();
    serve({
      [`GET ${URL}`]: () => Response.json(NOTE),
      [`PUT ${URL}`]: () =>
        Response.json({
          ...NOTE,
          body: "# 녹차\n75도에서 우린다.",
          content_hash: "h2",
          saved_at: AT,
          saved_by_name: "총무",
          index_status: "done",
        }),
    });
    render(<NoteEditor docId="d1" />);
    const box = await screen.findByLabelText("노트 본문");
    await user.clear(box);
    await user.type(box, "# 녹차\n75도에서 우린다.");
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(bodiesOf("PUT")).toEqual([
      { base_hash: "h1", body: "# 녹차\n75도에서 우린다.", semester: "2026-1" },
    ]);
    expect(await screen.findByText(/마지막 저장: .* · 총무 · 답변에 반영됨/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("shows the server's conflict message and keeps the edit", async () => {
    const user = userEvent.setup();
    serve({
      [`GET ${URL}`]: () => Response.json(NOTE),
      [`PUT ${URL}`]: () =>
        Response.json(
          { error: { code: "note_conflict", message: "다른 사람이 먼저 고쳤습니다." } },
          { status: 409 },
        ),
    });
    render(<NoteEditor docId="d1" />);
    await user.type(await screen.findByLabelText("노트 본문"), " 추가");
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("다른 사람이 먼저 고쳤습니다.");
    expect(screen.getByLabelText("노트 본문")).toHaveValue(`${NOTE.body} 추가`);
  });

  it("previews the draft as Markdown", async () => {
    const user = userEvent.setup();
    serve({ [`GET ${URL}`]: () => Response.json(NOTE) });
    render(<NoteEditor docId="d1" />);
    await screen.findByLabelText("노트 본문");
    await user.click(screen.getByRole("button", { name: "미리보기" }));
    const preview = screen.getByRole("region", { name: "미리보기" });
    expect(within(preview).getByRole("heading", { name: "녹차" })).toBeInTheDocument();
    expect(screen.queryByLabelText("노트 본문")).toBeNull();
    // Editing helpers hide in 미리보기 (운하 2026-12-15).
    // 미리보기에서는 편집 도구가 숨는다 (운하 2026-12-15).
    expect(screen.queryByRole("button", { name: "소제목 넣기" })).toBeNull();
  });

  // The 정보 editor's help, on notes too (운하 2026-12-15): ## for sections, - for
  // lists, the cursor put back without scrolling, and an amber unsaved line.
  // 정보 편집 도움을 노트에도 (운하 2026-12-15): 섹션은 ##, 목록은 -, 스크롤 없이
  // 커서를 되돌리고, 저장 안 된 줄에 주황 점.
  it("marks the cursor line as a ## heading or list item without scrolling", async () => {
    const user = userEvent.setup();
    serve({ [`GET ${URL}`]: () => Response.json(NOTE) });
    render(<NoteEditor docId="d1" />);
    const box = (await screen.findByLabelText("노트 본문")) as HTMLTextAreaElement;
    await user.clear(box);
    await user.type(box, "우리는 법");
    const focus = vi.spyOn(box, "focus");
    await user.click(screen.getByRole("button", { name: "소제목 넣기" }));
    expect(box).toHaveValue("## 우리는 법");
    await user.click(screen.getByRole("button", { name: "목록 넣기" }));
    expect(box).toHaveValue("- 우리는 법");
    await new Promise((done) => requestAnimationFrame(() => done(null)));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(screen.getByText("저장하지 않은 고침이 있습니다")).toBeInTheDocument();
  });

  it("shows the API error, e.g. a restricted note for staff", async () => {
    serve({
      [`GET ${URL}`]: () =>
        Response.json(
          { error: { code: "note_forbidden", message: "이 노트는 회장·owner만 볼 수 있습니다." } },
          { status: 403 },
        ),
    });
    render(<NoteEditor docId="d1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("회장·owner만");
    expect(screen.getByRole("link", { name: "자료 목록으로" })).toHaveAttribute("href", "/files");
  });
});

describe("NoteHistory inside the editor", () => {
  it("staff only look: no restore or delete buttons", async () => {
    const user = userEvent.setup();
    serve({
      [`GET ${URL}`]: () => Response.json(NOTE),
      [`GET ${URL}/versions`]: () =>
        Response.json([version("v2"), version("v1", { kind: "server_edit", saved_by_name: null })]),
    });
    render(<NoteEditor docId="d1" />);
    await screen.findByLabelText("노트 본문");
    await user.click(screen.getByRole("button", { name: "기록" }));
    expect(await screen.findByText(/서버 원본/, { selector: "span" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /판 보기/ })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /되돌리기/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /판 삭제/ })).toBeNull();
  });

  it("president restores and deletes old versions, never the current one", async () => {
    const user = userEvent.setup();
    const admin = { ...NOTE, can_restore: true, can_hide: true };
    serve({
      [`GET ${URL}`]: () => Response.json(admin),
      [`GET ${URL}/versions`]: () => Response.json([version("v2"), version("v1")]),
      [`POST ${URL}/versions/v1/hide`]: () => Response.json([version("v2")]),
    });
    render(<NoteEditor docId="d1" />);
    await screen.findByLabelText("노트 본문");
    await user.click(screen.getByRole("button", { name: "기록" }));
    // One old version: one restore and one delete button; the current one has neither.
    // 옛 판 하나: 되돌리기·삭제 버튼 하나씩. 현재 판에는 없다.
    expect(await screen.findAllByRole("button", { name: /판으로 되돌리기/ })).toHaveLength(1);
    const del = screen.getAllByRole("button", { name: /판 삭제/ });
    expect(del).toHaveLength(1);
    await user.click(del[0]);
    expect(screen.getByText(/서버에는 보관되어 owner가 되살릴 수 있습니다/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "삭제" }));
    expect(fetchMock).toHaveBeenCalledWith(`${URL}/versions/v1/hide`, { method: "POST" });
    expect(screen.getAllByRole("button", { name: /판 보기/ })).toHaveLength(1);
  });

  it("owner sees hidden versions greyed out and brings them back", async () => {
    const user = userEvent.setup();
    const owner = { ...NOTE, can_restore: true, can_hide: true, can_see_hidden: true };
    serve({
      [`GET ${URL}`]: () => Response.json(owner),
      [`GET ${URL}/versions`]: () =>
        Response.json([version("v2"), version("v1", { hidden: true })]),
      [`POST ${URL}/versions/v1/unhide`]: () => Response.json([version("v2"), version("v1")]),
    });
    render(<NoteEditor docId="d1" />);
    await screen.findByLabelText("노트 본문");
    await user.click(screen.getByRole("button", { name: "기록" }));
    expect(await screen.findByText(/삭제됨 \(owner만 보임\)/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /되살리기/ }));
    expect(fetchMock).toHaveBeenCalledWith(`${URL}/versions/v1/unhide`, { method: "POST" });
    expect(screen.queryByText(/삭제됨/)).toBeNull();
  });
});
