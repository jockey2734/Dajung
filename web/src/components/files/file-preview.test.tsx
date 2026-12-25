import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import type { FileEntry, FilePreview } from "@/types/files";

import { FilePreviewPanel } from "./file-preview";

const FILE: FileEntry = {
  doc_id: "doc 1",
  source_file: "테스트 안내.pdf",
  doc_type: "handover",
  semester: "2026-1",
  restricted: false,
  chunk_count: 2,
};

function preview(extra: Partial<FilePreview>): FilePreview {
  return {
    doc_id: FILE.doc_id,
    source_file: FILE.source_file,
    doc_type: FILE.doc_type,
    semester: FILE.semester,
    restricted: false,
    curated: false,
    locked: false,
    description: null,
    chunks: [{ index: 0, locator: null, text: "가상 본문" }],
    ...extra,
  };
}

function open(body: FilePreview) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body)));
  render(<FilePreviewPanel file={FILE} onClose={() => {}} />);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The original download in the panel footer (ADR-042, 운하 2026-12-25).
// 미리 보기 창 아래의 원본 내려받기 (ADR-042, 운하 2026-12-25).
describe("FilePreviewPanel original download", () => {
  it("offers the original as a plain download link with its type and size", async () => {
    open(preview({ downloadable: true, file_size: 1_258_291 }));
    const link = await screen.findByRole("link", { name: "원본 내려받기" });
    expect(link).toHaveAttribute("href", "/api/files/doc%201/download");
    expect(link).toHaveAttribute("download");
    expect(link).not.toHaveAttribute("target");
    expect(screen.getByText("PDF · 1.2MB")).toBeInTheDocument();
    expect(screen.queryByText("원본 파일은 서버에만 보관합니다.")).toBeNull();
  });

  it("says why when a curated note or a missing file cannot be downloaded", async () => {
    open(preview({ curated: true, downloadable: false }));
    expect(await screen.findByText("정리 노트는 앱에서 바로 읽습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "원본 내려받기" })).toBeNull();
    cleanup();
    open(preview({ downloadable: false, file_size: null }));
    expect(await screen.findByText("서버에서 원본 파일을 찾지 못했습니다. 운영자에게 알려 주세요.")).toBeInTheDocument();
  });

  it("shows nothing for a locked file or an API without the flag", async () => {
    open(preview({ locked: true, chunks: [], downloadable: false }));
    expect(await screen.findByText("열람 제한")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "원본 내려받기" })).toBeNull();
    expect(screen.queryByText(/원본 파일을 찾지 못했습니다/)).toBeNull();
    cleanup();
    open(preview({}));
    expect(await screen.findByText("가상 본문")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "원본 내려받기" })).toBeNull();
    expect(screen.queryByText(/원본 파일을 찾지 못했습니다/)).toBeNull();
  });
});
