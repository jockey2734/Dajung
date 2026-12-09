import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InfoOut, InfoVersionSummary } from "@/types/info";

const { InfoEditor } = await import("@/components/info/info-editor");

const AT = "2026-12-09T03:00:00+00:00";

const SAVED: InfoOut = {
  version_id: "v1",
  seq: 1,
  sections: [
    { title: "회비", body: "학기당 30,000원", changed_on: "2026-12-09" },
    { title: "쓰는 플랫폼", body: "Teams", changed_on: "2026-12-09" },
  ],
  saved_at: AT,
  saved_by_name: "총무",
  index_status: "done",
  can_restore: false,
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

function puts(): { base_version_id: string | null; sections: { title: string; body: string }[] }[] {
  return fetchMock.mock.calls
    .filter((args) => (args[1] as RequestInit | undefined)?.method === "PUT")
    .map((args) => JSON.parse(String((args[1] as RequestInit).body)) as never);
}

function gets(url: string): number {
  return fetchMock.mock.calls.filter(
    (args) => args[0] === url && ((args[1] as RequestInit | undefined)?.method ?? "GET") === "GET",
  ).length;
}

// Sections start collapsed as one-line rows; this opens one for editing.
// 섹션은 한 줄 행으로 접힌 채 시작한다. 이 함수가 하나를 편집하려고 연다.
async function openSection(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(await screen.findByRole("button", { name: new RegExp(`^${title}`) }));
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("InfoEditor", () => {
  it("shows the sections and who saved last", async () => {
    serve({ "GET /api/info": () => Response.json(SAVED) });
    render(<InfoEditor />);
    expect(await screen.findByText("학기당 30,000원")).toBeInTheDocument();
    expect(screen.getByText(/마지막 저장: .* · 총무/)).toBeInTheDocument();
    expect(screen.getByText(/답변에 반영됨/)).toBeInTheDocument();
    expect(screen.getByText(/개인정보는 적지 마세요/)).toBeInTheDocument();
  });

  it("saves edits with the version it started from", async () => {
    const user = userEvent.setup();
    serve({
      "GET /api/info": () => Response.json(SAVED),
      "PUT /api/info": () =>
        Response.json({
          ...SAVED,
          version_id: "v2",
          seq: 2,
          index_status: "pending",
          sections: [
            { title: "회비", body: "학기당 35,000원", changed_on: "2026-12-09" },
            SAVED.sections[1],
          ],
        }),
    });
    render(<InfoEditor />);
    const save = await screen.findByRole("button", { name: "저장" });
    expect(save).toBeDisabled();
    await openSection(user, "회비");
    const body = screen.getByRole("textbox", { name: "섹션 1 내용" });
    await user.clear(body);
    await user.type(body, "학기당 35,000원");
    await user.click(save);
    expect(puts()).toEqual([
      {
        base_version_id: "v1",
        sections: [
          { title: "회비", body: "학기당 35,000원" },
          { title: "쓰는 플랫폼", body: "Teams" },
        ],
      },
    ]);
    expect(await screen.findByText(/답변 반영 중/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("adds, moves and removes sections", async () => {
    const user = userEvent.setup();
    serve({
      "GET /api/info": () => Response.json(SAVED),
      "PUT /api/info": () => Response.json({ ...SAVED, version_id: "v2", seq: 2 }),
    });
    render(<InfoEditor />);
    await screen.findByText("Teams");
    // A new section opens ready to type.
    // 새 섹션은 바로 쓸 수 있게 열린 채로 추가된다.
    await user.click(screen.getByRole("button", { name: "섹션 추가" }));
    await user.type(screen.getByRole("textbox", { name: "섹션 3 제목" }), "집행부 결정");
    await user.click(screen.getByRole("button", { name: "섹션 3 위로" }));
    await openSection(user, "회비");
    await user.click(screen.getByRole("button", { name: "섹션 1 삭제" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(puts()[0].sections.map((s) => s.title)).toEqual(["집행부 결정", "쓰는 플랫폼"]);
  });

  it("explains a conflict instead of overwriting", async () => {
    const user = userEvent.setup();
    serve({
      "GET /api/info": () => Response.json(SAVED),
      "PUT /api/info": () =>
        Response.json(
          {
            error: {
              code: "info_conflict",
              message: "다른 집행부가 먼저 저장했습니다. 새로고침 후 다시 저장하세요.",
            },
          },
          { status: 409 },
        ),
    });
    render(<InfoEditor />);
    await openSection(user, "쓰는 플랫폼");
    await user.type(screen.getByRole("textbox", { name: "섹션 2 내용" }), ", Notion");
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("먼저 저장했습니다");
  });

  it("asks again every 5 s while indexing and gives up after 2 minutes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({ "GET /api/info": () => Response.json({ ...SAVED, index_status: "pending" }) });
    render(<InfoEditor />);
    expect(await screen.findByText(/답변 반영 중/)).toBeInTheDocument();
    expect(gets("/api/info")).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(gets("/api/info")).toBe(2);
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(screen.getByText(/반영 확인이 늦어지고 있습니다/)).toBeInTheDocument();
    const asked = gets("/api/info");
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(gets("/api/info")).toBe(asked);
  });

  it("shows restore only to owner and president, and restores after confirming", async () => {
    const user = userEvent.setup();
    const versions: InfoVersionSummary[] = [
      { version_id: "v2", seq: 2, saved_at: AT, saved_by_name: "총무", titles: ["회비"], restored_from: null },
      { version_id: "v1", seq: 1, saved_at: AT, saved_by_name: "회장", titles: ["회비", "쓰는 플랫폼"], restored_from: null },
    ];
    serve({
      "GET /api/info": () => Response.json({ ...SAVED, can_restore: true }),
      "GET /api/info/versions": () => Response.json(versions),
      "POST /api/info/versions/v1/restore": () =>
        Response.json({ ...SAVED, version_id: "v3", seq: 3, can_restore: true, index_status: "pending" }),
    });
    render(<InfoEditor />);
    await user.click(await screen.findByRole("button", { name: "기록" }));
    await user.click(await screen.findByRole("button", { name: "판 1 되돌리기" }));
    await user.click(await screen.findByRole("button", { name: "되돌리기" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/info/versions/v1/restore", { method: "POST" });
    expect(await screen.findByText(/답변 반영 중/)).toBeInTheDocument();
  });

  it("hides restore from staff but lets them view an old version", async () => {
    const user = userEvent.setup();
    serve({
      "GET /api/info": () => Response.json(SAVED),
      "GET /api/info/versions": () =>
        Response.json([
          { version_id: "v1", seq: 1, saved_at: AT, saved_by_name: "총무", titles: ["회비"], restored_from: null },
        ]),
      "GET /api/info/versions/v1": () =>
        Response.json({ ...SAVED, sections: [{ title: "회비", body: "옛 금액 20,000원", changed_on: "2026-03-01" }] }),
    });
    render(<InfoEditor />);
    await user.click(await screen.findByRole("button", { name: "기록" }));
    expect(screen.queryByRole("button", { name: /되돌리기/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "판 1 보기" }));
    expect(await screen.findByText("옛 금액 20,000원")).toBeInTheDocument();
  });
});

describe("InfoEditor section list", () => {
  it("starts as one short row per section, with no editors open", async () => {
    serve({ "GET /api/info": () => Response.json(SAVED) });
    render(<InfoEditor />);
    const row = await screen.findByRole("button", { name: /^회비/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(row).toHaveTextContent("학기당 30,000원");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("opens and closes a section in place", async () => {
    const user = userEvent.setup();
    serve({ "GET /api/info": () => Response.json(SAVED) });
    render(<InfoEditor />);
    await openSection(user, "회비");
    expect(screen.getByRole("textbox", { name: "섹션 1 내용" })).toHaveValue("학기당 30,000원");
    expect(screen.queryByRole("textbox", { name: "섹션 2 내용" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "섹션 1 접기" }));
    expect(screen.queryByRole("textbox", { name: "섹션 1 내용" })).not.toBeInTheDocument();
  });

  it("marks a collapsed row that has unsaved changes as 고침", async () => {
    const user = userEvent.setup();
    serve({ "GET /api/info": () => Response.json(SAVED) });
    render(<InfoEditor />);
    await openSection(user, "회비");
    expect(screen.queryByText("고침")).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "섹션 1 내용" }), " (인상)");
    await user.click(screen.getByRole("button", { name: "섹션 1 접기" }));
    expect(screen.getByRole("button", { name: /^회비/ })).toHaveTextContent("고침");
    expect(screen.getByRole("button", { name: /^쓰는 플랫폼/ })).not.toHaveTextContent("고침");
  });

  it("opens and closes every section at once", async () => {
    const user = userEvent.setup();
    serve({ "GET /api/info": () => Response.json(SAVED) });
    render(<InfoEditor />);
    await user.click(await screen.findByRole("button", { name: "모두 펼치기" }));
    expect(screen.getAllByRole("textbox", { name: /내용$/ })).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "모두 접기" }));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});

describe("summaryOf", () => {
  it("takes the first non-empty line without list or heading marks", async () => {
    const { summaryOf } = await import("@/components/info/info-editor");
    expect(summaryOf("\n\n- 학기당 30,000원\n- 신입 할인")).toBe("학기당 30,000원");
    expect(summaryOf("## 회의\n매주 화요일")).toBe("회의");
    expect(summaryOf("   ")).toBe("");
  });
});
