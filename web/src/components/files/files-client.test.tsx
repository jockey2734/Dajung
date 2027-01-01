import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { useFiles } from "@/lib/use-files";
import { useBudgetFiles } from "@/lib/use-budget-files";
import { useSharedFiles } from "@/lib/use-shared-files";
import { RoleProvider } from "@/lib/role-context";
import type { FileEntry } from "@/types/files";

import { FilesClient, splitPath } from "./files-client";

vi.mock("@/lib/use-files", () => ({
  useFiles: vi.fn(),
}));
// The 공유 파일 shelf fetches on its own; keep it quiet unless a test fills it.
// 공유 파일 칸은 따로 불러온다. 테스트가 채우지 않으면 비워 둔다.
vi.mock("@/lib/use-budget-files", () => ({ useBudgetFiles: vi.fn() }));
vi.mock("@/lib/use-shared-files", () => ({
  useSharedFiles: vi.fn(() => []),
}));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const mockUseFiles = vi.mocked(useFiles);
const mockUseSharedFiles = vi.mocked(useSharedFiles);
const mockUseBudgetFiles = vi.mocked(useBudgetFiles);

beforeEach(() => {
  mockUseSharedFiles.mockReturnValue([]);
  mockUseBudgetFiles.mockReturnValue([]);
});

const FILES: FileEntry[] = [
  {
    doc_id: "doc-1",
    source_file: "예산안.xlsx",
    doc_type: "budget",
    semester: "2026-1",
    restricted: true,
    chunk_count: 3,
  },
  {
    doc_id: "doc-2",
    source_file: "운영 가이드.md",
    doc_type: "unknown_type",
    semester: null,
    restricted: false,
    chunk_count: 8,
  },
];

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("FilesClient", () => {
  it("opens confirmed minutes on their own page and leaves deleting to it", async () => {
    const user = userEvent.setup();
    const minutes = { ...FILES[1], doc_id: "doc-3", source_file: "2027-01-09 정기 회의.md", minutes_id: "m1" };
    mockUseFiles.mockReturnValue({ files: [FILES[0], minutes], loading: false, error: null, refetch: () => {} });
    const onBulk = vi.fn();
    render(<FilesClient embedded onDeleteRequest={() => {}} onBulkDeleteRequest={onBulk} />);
    expect(screen.queryByRole("button", { name: "2027-01-09 정기 회의.md 삭제" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "2027-01-09 정기 회의.md 선택" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "보이는 자료 모두 선택" }));
    expect(screen.getByText(/1개 선택/)).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "2027-01-09 정기 회의.md" })[0]);
    expect(push).toHaveBeenCalledWith("/minutes/m1");
  });

  it("filters the read-only list by source filename", async () => {
    const user = userEvent.setup();
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });

    render(<FilesClient />);

    expect(screen.getAllByRole("button", { name: "예산안.xlsx" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "운영 가이드.md" }).length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText("파일명 검색"), "예산");

    expect(screen.getAllByRole("button", { name: "예산안.xlsx" }).length).toBeGreaterThan(0);
    expect(screen.queryByText("운영 가이드.md")).toBeNull();
    expect(screen.getAllByText("제한").length).toBeGreaterThan(0);
  });

  it("opens already searched from a 피드백 link (2026-12-13)", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });

    render(<FilesClient initialQuery="예산안.xlsx" />);

    expect(screen.getByLabelText("파일명 검색")).toHaveValue("예산안.xlsx");
    expect(screen.queryByText("운영 가이드.md")).toBeNull();
  });

    it("renders the empty indexed-files message", () => {
    mockUseFiles.mockReturnValue({ files: [], loading: false, error: null, refetch: () => {} });

    render(<FilesClient />);

    expect(screen.getByText("인덱싱된 자료가 없습니다")).toBeInTheDocument();
  });

  it("marks curated notes and links them to the editor or the 정보 page", () => {
    const notes: FileEntry[] = [
      { doc_id: "n1", source_file: "녹차.md", doc_type: "tea_knowledge", semester: null, restricted: false, chunk_count: 2, curated: true },
      { doc_id: "n2", source_file: "현재_정보.md", doc_type: "operation_rule", semester: "2026-2", restricted: false, chunk_count: 1, curated: true },
      { doc_id: "n3", source_file: "비밀.md", doc_type: "operation_rule", semester: null, restricted: true, chunk_count: 1, curated: true },
      { doc_id: "r1", source_file: "예산안.xlsx", doc_type: "budget", semester: null, restricted: false, chunk_count: 3 },
    ];
    mockUseFiles.mockReturnValue({ files: notes, loading: false, error: null, refetch: () => {} });

    render(
      <RoleProvider role="staff">
        <FilesClient />
      </RoleProvider>,
    );

    expect(screen.getAllByText("정리").length).toBe(6);
    // Research notes open read-only for staff (ADR-036, 2026-12-16).
    // 연구 노트는 집행부에게 읽기로 열린다 (ADR-036, 2026-12-16).
    expect(screen.getAllByLabelText("녹차.md 보기")[0]).toHaveAttribute("href", "/files/notes/n1");
    expect(screen.queryByLabelText("녹차.md 편집")).toBeNull();
    expect(screen.getAllByLabelText("현재_정보.md 편집")[0]).toHaveAttribute("href", "/info");
    // Restricted notes are for owner and president; raw files never get an edit link.
    // 제한 노트는 owner·회장 몫. 원자료에는 편집 링크가 없다.
    expect(screen.queryByLabelText("비밀.md 편집")).toBeNull();
    expect(screen.queryByLabelText("예산안.xlsx 편집")).toBeNull();
    expect(screen.getByRole("button", { name: "새 노트" })).toBeInTheDocument();
  });

  it("offers the owner 편집 on research notes", () => {
    const notes: FileEntry[] = [
      { doc_id: "n1", source_file: "녹차.md", doc_type: "tea_knowledge", semester: null, restricted: false, chunk_count: 2, curated: true },
      { doc_id: "n4", source_file: "핸드드립.md", doc_type: "coffee_knowledge", semester: null, restricted: false, chunk_count: 2, curated: true },
    ];
    mockUseFiles.mockReturnValue({ files: notes, loading: false, error: null, refetch: () => {} });

    render(
      <RoleProvider role="owner">
        <FilesClient />
      </RoleProvider>,
    );

    expect(screen.getAllByLabelText("녹차.md 편집")[0]).toHaveAttribute("href", "/files/notes/n1");
    expect(screen.getAllByLabelText("핸드드립.md 편집")[0]).toHaveAttribute("href", "/files/notes/n4");
  });

  it("lets the president edit restricted notes and hides 새 노트 in the admin tab", () => {
    const notes: FileEntry[] = [
      { doc_id: "n3", source_file: "비밀.md", doc_type: "operation_rule", semester: null, restricted: true, chunk_count: 1, curated: true },
    ];
    mockUseFiles.mockReturnValue({ files: notes, loading: false, error: null, refetch: () => {} });

    render(
      <RoleProvider role="president">
        <FilesClient embedded />
      </RoleProvider>,
    );

    expect(screen.getAllByLabelText("비밀.md 편집")[0]).toHaveAttribute("href", "/files/notes/n3");
    expect(screen.queryByRole("button", { name: "새 노트" })).toBeNull();
  });
});

// Phones list each file as a short row: name, folder (if any), then kind · semester.
// 휴대폰은 파일마다 짧은 행: 이름, 폴더(있으면), 종류·학기.
describe("FilesClient filters and preview (2026-12-13)", () => {
  function renderFiles() {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: vi.fn() });
    render(<FilesClient />);
  }

  afterEach(() => vi.unstubAllGlobals());

  it("filters by type pill and by year", async () => {
    const user = userEvent.setup();
    renderFiles();
    expect(screen.getByRole("button", { name: "전체 2" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "예산 1" }));
    expect(screen.queryByText("운영 가이드.md")).toBeNull();
    await user.click(screen.getByRole("button", { name: "전체 2" }));
    await user.selectOptions(screen.getByLabelText("연도"), "unknown");
    expect(screen.queryAllByText("예산안.xlsx")).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: "운영 가이드.md" }).length).toBeGreaterThan(0);
  });

  it("opens the preview with the AI description and the text pieces", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        ...FILES[1],
        curated: false,
        locked: false,
        description: "가상 설명입니다",
        chunks: [{ index: 0, locator: "p.1", text: "가상 본문 조각" }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderFiles();
    await user.click(screen.getAllByRole("button", { name: "운영 가이드.md" })[0]);
    expect(fetchMock).toHaveBeenCalledWith("/api/files/doc-2");
    expect(await screen.findByText("가상 설명입니다")).toBeInTheDocument();
    expect(screen.getByText("가상 본문 조각")).toBeInTheDocument();
    // A file with one piece shows where it is, not a piece number (운하 2027-01-01).
    // 조각이 하나인 파일은 조각 번호가 아니라 위치만 보인다 (운하 2027-01-01).
    expect(screen.getByText("1쪽")).toBeInTheDocument();
    expect(screen.queryByText(/번 조각/)).toBeNull();
    // An API without the downloadable flag gets no download link (ADR-042).
    // 받을 수 있음 값이 없는 API에는 내려받기 링크가 없다 (ADR-042).
    expect(screen.queryByRole("link", { name: /내려받기/ })).toBeNull();
  });

  it("shows 열람 제한 and no text for a locked file", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ ...FILES[0], curated: false, locked: true, description: null, chunks: [] }),
      ),
    );
    renderFiles();
    await user.click(screen.getAllByRole("button", { name: "예산안.xlsx" })[0]);
    expect(await screen.findByText("열람 제한")).toBeInTheDocument();
    expect(screen.queryByText("AI 설명")).toBeNull();
  });
});

// 공유 파일 on top of 자료 (ADR-042, 운하 2026-12-25).
// 자료 위쪽의 공유 파일 (ADR-042, 운하 2026-12-25).
describe("FilesClient 공유 파일", () => {
  const SHARED = [
    {
      id: "s-1",
      name: "테스트 서식.hwp",
      note: null,
      ext: "hwp",
      size: 2048,
      has_thumbnail: false,
      created_at: "2026-12-25T00:00:00Z",
    },
  ];

  it("shows the shelf above the list when something is shared", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    mockUseSharedFiles.mockReturnValue(SHARED);
    render(<FilesClient />);
    expect(mockUseSharedFiles).toHaveBeenCalledWith(true);
    expect(screen.getByRole("heading", { name: "공유 파일" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /테스트 서식\.hwp/ })).toHaveAttribute(
      "href",
      "/api/shared-files/s-1/download",
    );
  });

  it("leaves the shelf out when nothing is shared and in the admin tab", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    expect(screen.queryByRole("heading", { name: "공유 파일" })).toBeNull();
    cleanup();
    mockUseSharedFiles.mockClear();
    mockUseSharedFiles.mockReturnValue(SHARED);
    render(<FilesClient embedded />);
    expect(mockUseSharedFiles).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("heading", { name: "공유 파일" })).toBeNull();
  });
});

// 예산·회계 파일 on 자료 (운하 2027-01-01): only when the api sent some, never in the admin tab.
// 자료의 예산·회계 파일 (운하 2027-01-01): api가 보냈을 때만, 관리 탭에는 없다.
describe("FilesClient 예산·회계 파일", () => {
  const BUDGET = [
    { id: "b-1", name: "테스트 영수증.pdf", category: "재정/영수증-증빙", semester: "2025-1", size: 2048 },
  ];

  it("shows the section only when there are files, and not in the admin tab", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    expect(screen.queryByText(/예산·회계 파일/)).toBeNull();
    cleanup();
    mockUseBudgetFiles.mockReturnValue(BUDGET);
    render(<FilesClient />);
    expect(mockUseBudgetFiles).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(/예산·회계 파일/)).toHaveTextContent("1개");
    cleanup();
    render(<FilesClient embedded />);
    expect(mockUseBudgetFiles).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText(/예산·회계 파일/)).toBeNull();
  });
});

describe("splitPath", () => {
  it("splits the folder from the name", () => {
    expect(splitPath("knowledge/차_지식/보이차.md")).toEqual(["knowledge/차_지식", "보이차.md"]);
  });

  it("gives a top-level file no folder", () => {
    expect(splitPath("소모임 공지.docx")).toEqual(["", "소모임 공지.docx"]);
  });
});

// 운하 2026-12-15: 제한 is an access filter in the toolbar, the 학기 column is 시기, and
// extensions are muted.
// 운하 2026-12-15: 제한은 도구 줄의 접근 거르기, 학기 칸은 시기, 확장자는 옅게.
describe("FilesClient toolbar and table polish (2026-12-15)", () => {
  it("keeps 제한 out of the kind pills and filters from the toolbar", async () => {
    const user = userEvent.setup();
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    const kinds = screen.getByRole("group", { name: "종류" });
    expect(within(kinds).queryByRole("button", { name: /제한/ })).toBeNull();
    const toggle = screen.getByRole("button", { name: "제한 문서만 1" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "운영 가이드.md" })).toBeNull();
  });

  it("labels the period column 시기 and reads the semester out", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    expect(screen.getByRole("columnheader", { name: "시기" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "학기" })).toBeNull();
    expect(screen.getAllByText("2026년 1학기").length).toBeGreaterThan(0);
    expect(screen.getAllByText("시기 미상").length).toBeGreaterThan(0);
  });

  it("mutes the extension apart from the title", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    const ext = screen.getAllByText(".xlsx")[0];
    expect(ext).toHaveClass("text-taupe");
  });
});

// improve.md step 2 (운하 2026-12-15): no title box, one toolbar, one row of kinds,
// and the list on a frosted sheet.
// improve.md 2단계 (운하 2026-12-15): 제목 상자 없이 도구 막대 하나, 종류는 한 줄,
// 목록은 반투명 시트 위.
describe("FilesClient archive layout (2026-12-15)", () => {
  it("drops the title box but keeps an h1 and the count in the toolbar", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    expect(screen.getByRole("heading", { level: 1, name: "자료 목록" })).toHaveClass("sr-only");
    const toolbar = document.querySelector("[data-files-toolbar]") as HTMLElement;
    expect(within(toolbar).getByText(`${FILES.length}개 자료`)).toBeInTheDocument();
    expect(within(toolbar).getByRole("textbox", { name: "파일명 검색" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "제한 문서만 1" })).toBeInTheDocument();
  });

  it("keeps the kinds on one scrolling row with a faded edge", () => {
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    const kinds = screen.getByRole("group", { name: "종류" });
    expect(kinds).toHaveClass("overflow-x-auto");
    expect(kinds.className).not.toContain("flex-wrap");
    expect(kinds.className).toContain("mask-image");
  });

  it("shows how many match next to the count while filtering", async () => {
    const user = userEvent.setup();
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });
    render(<FilesClient />);
    await user.click(screen.getByRole("button", { name: "제한 문서만 1" }));
    expect(screen.getByText(/1개 보는 중/)).toBeInTheDocument();
  });
});
