import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/files";

// Stable router identity — see invitations-tab.test.tsx.
// 안정된 router identity — invitations-tab.test.tsx 참고.
const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { DocsTab } = await import("@/components/admin/docs-tab");

const fileFixture: FileEntry = {
  doc_id: "doc-1",
  source_file: "다도_기초.md",
  doc_type: "knowledge",
  semester: null,
  restricted: false,
  chunk_count: 4,
};

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    // Backend should never include 사건사고 (ADR-013) — the fixture includes
    // it anyway to prove the FE's second-layer filter.
    // 백엔드는 사건사고를 절대 포함하면 안 되지만(ADR-013), FE의 2차 필터를
    // 증명하기 위해 픽스처에 일부러 넣는다.
    if (url === "/api/admin/docs/folders") {
      return Response.json(["회의록", "사건사고", "세미나"]);
    }
    if (url === "/api/files") {
      return Response.json({ files: [fileFixture] });
    }
    if (url === "/api/admin/docs/doc-1" && init?.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("DocsTab folder whitelist (webapp-spec S21 / ADR-013)", () => {
  it("never offers 사건사고 in the upload folder dropdown", async () => {
    const user = userEvent.setup();
    render(<DocsTab />);

    await user.click(await screen.findByRole("button", { name: "자료 올리기" }));
    const select = await screen.findByLabelText("폴더");
    const options = within(select).getAllByRole("option").map((o) => o.textContent);

    expect(options).toContain("회의록");
    expect(options).toContain("세미나");
    expect(options).not.toContain("사건사고");
  });
});

describe("DocsTab delete confirm flow (webapp-spec S21)", () => {
  it("deletes only after the confirm dialog — cancel sends nothing", async () => {
    const user = userEvent.setup();
    render(<DocsTab />);

    const deleteCalls = () =>
      fetchMock.mock.calls.filter(
        ([, init]) => (init as RequestInit | undefined)?.method === "DELETE",
      );

    await user.click((await screen.findAllByRole("button", { name: "다도_기초.md 삭제" }))[0]);
    expect(
      await screen.findByText(/원본은 서버 휴지통으로 옮겨지며, 되살리려면 다시 올려야 합니다/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(deleteCalls()).toHaveLength(0);

    await user.click(screen.getAllByRole("button", { name: "다도_기초.md 삭제" })[0]);
    await user.click(await screen.findByRole("button", { name: "삭제" }));

    expect(deleteCalls()).toHaveLength(1);
    expect(String(deleteCalls()[0][0])).toBe("/api/admin/docs/doc-1");
  });
});

describe("DocsTab bulk delete (운하 2026-12-13)", () => {
  const second: FileEntry = { ...fileFixture, doc_id: "doc-2", source_file: "회의록_3월.docx" };
  const locked: FileEntry = { ...fileFixture, doc_id: "doc-3", source_file: "명단.xlsx", restricted: true };

  function serve(failing: string[] = []) {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/admin/docs/folders") return Response.json(["회의록"]);
      if (url === "/api/files") return Response.json({ files: [fileFixture, second, locked] });
      if (init?.method === "DELETE") {
        const id = url.split("/").pop() as string;
        return failing.includes(id)
          ? Response.json({ error: { code: "qdrant_down", message: "실패" } }, { status: 503 })
          : new Response(null, { status: 204 });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
  }

  const deletes = () =>
    fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === "DELETE")
      .map(([url]) => String(url));

  it("selects all shown, confirms once, then deletes one by one", async () => {
    serve();
    const user = userEvent.setup();
    render(<DocsTab />);
    await user.click(await screen.findByRole("checkbox", { name: "보이는 자료 모두 선택" }));
    const bar = screen.getByRole("region", { name: "선택한 자료" });
    expect(within(bar).getByText("3개 선택됨")).toBeInTheDocument();
    await user.click(within(bar).getByRole("button", { name: /선택 삭제/ }));

    const list = await screen.findByRole("list", { name: "삭제할 자료" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(deletes()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "3개 삭제" }));

    await vi.waitFor(() => expect(deletes()).toHaveLength(3));
    // In the order shown (파일명순: 다 · 명 · 회).
    // 보이는 순서대로 (파일명순: 다 · 명 · 회).
    expect(deletes()).toEqual(["/api/admin/docs/doc-1", "/api/admin/docs/doc-3", "/api/admin/docs/doc-2"]);
    await vi.waitFor(() => expect(screen.queryByRole("list", { name: "삭제할 자료" })).toBeNull());
  });

  it("names the ones that failed and keeps going", async () => {
    serve(["doc-2"]);
    const user = userEvent.setup();
    render(<DocsTab />);
    await user.click((await screen.findAllByRole("checkbox", { name: "다도_기초.md 선택" }))[0]);
    await user.click(screen.getAllByRole("checkbox", { name: "회의록_3월.docx 선택" })[0]);
    await user.click(screen.getByRole("button", { name: /선택 삭제/ }));
    await user.click(await screen.findByRole("button", { name: "2개 삭제" }));

    const failed = await screen.findByRole("list", { name: "삭제하지 못한 자료" });
    expect(within(failed).getByText("회의록_3월.docx")).toBeInTheDocument();
    expect(within(failed).queryByText("다도_기초.md")).toBeNull();
    expect(deletes()).toHaveLength(2);
  });

  it("filters to restricted files with the 제한 pill and clears the selection", async () => {
    serve();
    const user = userEvent.setup();
    render(<DocsTab />);
    await user.click((await screen.findAllByRole("checkbox", { name: "다도_기초.md 선택" }))[0]);
    expect(screen.getByText("1개 선택됨")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /제한 문서만 1/ }));
    expect(screen.queryByText("1개 선택됨")).toBeNull();
    const table = within(screen.getByRole("table"));
    expect(table.getByRole("button", { name: "명단.xlsx" })).toBeInTheDocument();
    expect(table.queryByRole("button", { name: "다도_기초.md" })).toBeNull();
  });
});
