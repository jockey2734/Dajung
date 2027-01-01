import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// Stable router identity, like the real hook (see invitations-tab.test.tsx).
// 실제 훅처럼 안정된 router identity (invitations-tab.test.tsx 참고).
const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { SharedFilesTab } = await import("@/components/admin/shared-files-tab");

// 관리 → 공유 파일 (ADR-042, 운하 2026-12-25). Neutral fixtures only.
// 관리 → 공유 파일 (ADR-042, 운하 2026-12-25). 중립적인 예시만 쓴다.
const LOGO = {
  id: "s-1",
  name: "테스트 로고.png",
  path: "로고/테스트 로고.png",
  note: "지금 로고",
  ext: "png",
  size: 1_258_291,
  available: true,
  added_by: "테스트 관리자",
  created_at: "2026-12-25T11:00:00Z",
};
const GONE = {
  id: "s-2",
  name: "테스트 안내.pdf",
  path: "테스트 안내.pdf",
  note: null,
  ext: "pdf",
  size: null,
  available: false,
  added_by: "테스트 관리자",
  created_at: "2026-12-24T11:00:00Z",
};
const ROSTER = {
  name: "테스트 명단.xlsx",
  path: "로고/테스트 명단.xlsx",
  ext: "xlsx",
  size: 34_816,
  category: "회원/명단",
  tags: ["PII-정제필요"],
  shared_id: null,
};
const PICTURE = {
  name: "테스트 로고.png",
  path: "로고/테스트 로고.png",
  ext: "png",
  size: 1_258_291,
  category: "홍보/로고",
  tags: ["이미지-ingest제외"],
  shared_id: "s-1",
};

const fetchMock = vi.fn();
let listRows: unknown[] = [];
let postStatus = 201;
let pickerRows: unknown[] = [];

beforeEach(() => {
  listRows = [LOGO, GONE];
  postStatus = 201;
  pickerRows = [PICTURE, ROSTER];
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === "/api/admin/shared-files" && method === "POST") {
      if (postStatus === 409) {
        return Response.json(
          { error: { code: "already_shared", message: "이미 공유한 파일입니다." } },
          { status: 409 },
        );
      }
      const body = JSON.parse(String(init?.body)) as { path: string; note: string | null };
      return Response.json(
        {
          id: "s-9",
          name: body.path.split("/").pop(),
          path: body.path,
          note: body.note,
          ext: "xlsx",
          size: 34_816,
          available: true,
          added_by: "테스트 관리자",
          created_at: "2026-12-25T12:00:00Z",
        },
        { status: 201 },
      );
    }
    if (url === "/api/admin/shared-files") return Response.json({ files: listRows });
    if (url.startsWith("/api/admin/shared-files/s-") && method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    if (url === "/api/admin/shared-files/browse?path=") {
      return Response.json({ path: "", folders: ["로고", "추가"], files: [] });
    }
    if (url === `/api/admin/shared-files/browse?path=${encodeURIComponent("로고")}`) {
      return Response.json({ path: "로고", folders: [], files: pickerRows });
    }
    if (url === `/api/admin/shared-files/browse?path=${encodeURIComponent("추가")}`) {
      return Response.json(
        { error: { code: "bad_path", message: "이 폴더는 볼 수 없습니다." } },
        { status: 422 },
      );
    }
    throw new Error(`unexpected fetch: ${method} ${url}`);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  window.sessionStorage.clear();
});

async function openFolder(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole("button", { name }));
}

describe("picker pictures (운하 2027-01-01)", () => {
  it("shows a picture as itself, and keeps the icon where the viewer may not share", async () => {
    const closed = { ...PICTURE, name: "닫힌 그림.jpg", path: "로고/닫힌 그림.jpg", shared_id: null, can_share: false };
    pickerRows = [PICTURE, closed, ROSTER];
    const user = userEvent.setup();
    render(<SharedFilesTab />);
    await openFolder(user, "로고");
    await screen.findByText("닫힌 그림.jpg");
    const pictures = document.querySelectorAll("[data-picker-list] img");
    expect(pictures).toHaveLength(1);
    expect(pictures[0]).toHaveAttribute("loading", "lazy");
    expect(pictures[0].getAttribute("src")).toContain(
      `/api/admin/shared-files/thumbnail?path=${encodeURIComponent(PICTURE.path)}`,
    );
  });
});

describe("SharedFilesTab list (ADR-042)", () => {
  it("reads like 집행부's shelf and flags a file that went missing", async () => {
    render(<SharedFilesTab />);
    const list = await waitFor(() => {
      const found = document.querySelector("[data-shared-list]");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    expect(within(list).getByText("지금 로고 · PNG · 1.2MB")).toBeInTheDocument();
    // The matcher folds spaces, so the non-breaking date is checked on the raw text.
    // 찾기는 공백을 접으므로, 줄이 안 바뀌는 날짜는 원래 글자에서 확인한다.
    const origin = within(list).getByText(/^로고 · 테스트 관리자 · (2026년 )?12월 25일$/);
    expect(origin.textContent).toMatch(/12월\u00a025일$/);
    expect(within(list).getByText("파일 없음")).toBeInTheDocument();
    expect(within(list).getByText(/찾지 못해 집행부에게 보이지 않습니다/)).toBeInTheDocument();
    expect(within(list).getByText(/^맨 위 폴더 · 테스트 관리자/)).toBeInTheDocument();
    expect(screen.getByText("2개")).toBeInTheDocument();
  });

  it("says the shelf stays hidden while nothing is shared", async () => {
    listRows = [];
    render(<SharedFilesTab />);
    expect(await screen.findByText(/아직 공유한 파일이 없습니다/)).toHaveTextContent(
      "자료 화면에 ‘공유 파일’ 칸이 보이지 않습니다",
    );
  });

  it("stops sharing after a named confirm and drops the row", async () => {
    const user = userEvent.setup();
    render(<SharedFilesTab />);
    await user.click(await screen.findByRole("button", { name: "테스트 로고.png 공유 멈추기" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("테스트 로고.png")).toBeInTheDocument();
    expect(within(dialog).getByText(/서버의 파일과 내려받기 기록은 그대로/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "공유 멈추기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/shared-files/s-1", { method: "DELETE" });
    expect(screen.queryByRole("button", { name: "테스트 로고.png 공유 멈추기" })).toBeNull();
    expect(window.sessionStorage.getItem("dajung.toast")).toBe("공유를 멈췄습니다.");
  });
});

describe("SharedFilesTab picker (ADR-042)", () => {
  it("offers no share button for a file only 회장 may share (운하 2027-01-01)", async () => {
    const user = userEvent.setup();
    pickerRows = [{ ...ROSTER, can_share: false }];
    render(<SharedFilesTab />);
    await openFolder(user, "로고");
    expect(await screen.findByText("회장만 공유")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "테스트 명단.xlsx 공유하기" })).toBeNull();
  });

  it("walks folders with a path you can click back along, with tags shown", async () => {
    const user = userEvent.setup();
    render(<SharedFilesTab />);
    await openFolder(user, "로고");
    const nav = await screen.findByRole("navigation", { name: "폴더 위치" });
    await waitFor(() => expect(within(nav).getByText("로고")).toHaveAttribute("aria-current", "location"));
    // Personal data is shown in plain Korean; the picture-only tag is not shown.
    // 개인정보는 쉬운 말로 보이고, 그림 전용 태그는 보이지 않는다.
    const tag = await screen.findByText("개인정보 정리 필요");
    expect(tag).toHaveAttribute("title", "PII-정제필요");
    expect(screen.queryByText(/이미지-ingest제외/)).toBeNull();
    expect(screen.getByText("XLSX · 34KB · 회원/명단")).toBeInTheDocument();
    // The tagged file can still be shared; the already shared one says so.
    // 태그가 있어도 공유할 수 있고, 이미 공유한 파일은 그렇다고 보인다.
    expect(screen.getByRole("button", { name: "테스트 명단.xlsx 공유하기" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "테스트 로고.png 공유하기" })).toBeNull();
    expect(screen.getAllByText("공유 중").length).toBeGreaterThan(0);
    await user.click(within(nav).getByRole("button", { name: "전체" }));
    expect(await screen.findByRole("button", { name: "추가" })).toBeInTheDocument();
  });

  it("filters the open folder by name, ignoring spaces", async () => {
    const user = userEvent.setup();
    render(<SharedFilesTab />);
    await openFolder(user, "로고");
    await screen.findByText("테스트 명단.xlsx");
    await user.type(screen.getByRole("searchbox", { name: "이 폴더에서 이름으로 찾기" }), "테스트명단");
    expect(screen.queryByRole("button", { name: "테스트 명단.xlsx 공유하기" })).not.toBeNull();
    expect(document.querySelectorAll("[data-picker-list] > li")).toHaveLength(1);
    await user.clear(screen.getByRole("searchbox", { name: "이 폴더에서 이름으로 찾기" }));
    await user.type(screen.getByRole("searchbox", { name: "이 폴더에서 이름으로 찾기" }), "없는이름");
    expect(screen.getByText("이 폴더에는 찾는 이름이 없습니다.")).toBeInTheDocument();
  });

  it("shares with a note, then lists the file and marks it shared", async () => {
    const user = userEvent.setup();
    render(<SharedFilesTab />);
    await openFolder(user, "로고");
    await user.click(await screen.findByRole("button", { name: "테스트 명단.xlsx 공유하기" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("로고/테스트 명단.xlsx")).toBeInTheDocument();
    expect(within(dialog).getByText("개인정보 정리 필요")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("메모 (선택)"), "테스트 메모{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "POST");
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({
      path: "로고/테스트 명단.xlsx",
      note: "테스트 메모",
    });
    expect(screen.getByRole("button", { name: "테스트 명단.xlsx 공유 멈추기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "테스트 명단.xlsx 공유하기" })).toBeNull();
    expect(screen.getByText("3개")).toBeInTheDocument();
    expect(window.sessionStorage.getItem("dajung.toast")).toBe("공유 파일에 올렸습니다.");
  });

  it("shows the server's reason when the file was already shared, and reloads the list", async () => {
    postStatus = 409;
    const user = userEvent.setup();
    render(<SharedFilesTab />);
    await openFolder(user, "로고");
    await user.click(await screen.findByRole("button", { name: "테스트 명단.xlsx 공유하기" }));
    const dialog = await screen.findByRole("dialog");
    const listCalls = () => fetchMock.mock.calls.filter(([url, init]) => url === "/api/admin/shared-files" && !init).length;
    const before = listCalls();
    await user.click(within(dialog).getByRole("button", { name: "공유하기" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("이미 공유한 파일입니다.");
    await waitFor(() => expect(listCalls()).toBe(before + 1));
  });

  it("explains a folder it may not open and offers a way back", async () => {
    const user = userEvent.setup();
    render(<SharedFilesTab />);
    await openFolder(user, "추가");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("이 폴더는 볼 수 없습니다.");
    await user.click(within(alert).getByRole("button", { name: "처음 폴더로" }));
    expect(await screen.findByRole("button", { name: "로고" })).toBeInTheDocument();
  });
});
