import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { useFiles } from "@/lib/use-files";
import { RoleProvider } from "@/lib/role-context";
import type { FileEntry } from "@/types/files";

import { FilesClient, splitPath } from "./files-client";

vi.mock("@/lib/use-files", () => ({
  useFiles: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const mockUseFiles = vi.mocked(useFiles);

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
  it("filters the read-only list by source filename", async () => {
    const user = userEvent.setup();
    mockUseFiles.mockReturnValue({ files: FILES, loading: false, error: null, refetch: () => {} });

    render(<FilesClient />);

    expect(screen.getAllByText("예산안.xlsx").length).toBeGreaterThan(0);
    expect(screen.getAllByText("운영 가이드.md").length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText("파일명 검색"), "예산");

    expect(screen.getAllByText("예산안.xlsx").length).toBeGreaterThan(0);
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
    expect(screen.getAllByLabelText("녹차.md 편집")[0]).toHaveAttribute("href", "/files/notes/n1");
    expect(screen.getAllByLabelText("현재_정보.md 편집")[0]).toHaveAttribute("href", "/info");
    // Restricted notes are for owner and president; raw files never get an edit link.
    // 제한 노트는 owner·회장 몫. 원자료에는 편집 링크가 없다.
    expect(screen.queryByLabelText("비밀.md 편집")).toBeNull();
    expect(screen.queryByLabelText("예산안.xlsx 편집")).toBeNull();
    expect(screen.getByRole("button", { name: "새 노트" })).toBeInTheDocument();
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
    expect(screen.getAllByText("운영 가이드.md").length).toBeGreaterThan(0);
  });

  it("opens the preview with the AI description and the text pieces", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        ...FILES[1],
        curated: false,
        locked: false,
        description: "가상 설명입니다",
        chunks: [{ index: 0, locator: "1쪽", text: "가상 본문 조각" }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderFiles();
    await user.click(screen.getAllByRole("button", { name: "운영 가이드.md" })[0]);
    expect(fetchMock).toHaveBeenCalledWith("/api/files/doc-2");
    expect(await screen.findByText("가상 설명입니다")).toBeInTheDocument();
    expect(screen.getByText("가상 본문 조각")).toBeInTheDocument();
    expect(screen.getByText("1번 조각 · 1쪽")).toBeInTheDocument();
    // No download: original files stay on the server.
    // 다운로드 없음: 원본은 서버에만.
    expect(screen.queryByRole("button", { name: /다운로드/ })).toBeNull();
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

describe("splitPath", () => {
  it("splits the folder from the name", () => {
    expect(splitPath("knowledge/차_지식/보이차.md")).toEqual(["knowledge/차_지식", "보이차.md"]);
  });

  it("gives a top-level file no folder", () => {
    expect(splitPath("소모임 공지.docx")).toEqual(["", "소모임 공지.docx"]);
  });
});

