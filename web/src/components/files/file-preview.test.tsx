import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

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

// The overview box and the line above each piece (운하 2027-01-01).
// 요약 칸과 조각 위의 한 줄 (운하 2027-01-01).
describe("FilePreviewPanel overview and piece lines", () => {
  it("leads each piece with what it is instead of a piece number", async () => {
    open(
      preview({
        description: "가상 문서 요약입니다.",
        chunks: [
          { index: 0, locator: "p.1", text: "가상 본문 하나", context: "회원 자격 부분." },
          { index: 1, locator: "sec", text: "가상 본문 둘", context: "임원 선출 부분." },
        ],
      }),
    );
    expect(await screen.findByText("가상 문서 요약입니다.")).toBeInTheDocument();
    expect(screen.getByText("p.1 · 회원 자격 부분.")).toBeInTheDocument();
    // "sec" tells the reader nothing, so only the sentence shows.
    // "sec"는 읽는 사람에게 쓸모가 없어 문장만 보인다.
    expect(screen.getByText("임원 선출 부분.")).toBeInTheDocument();
    expect(screen.queryByText(/번 조각/)).toBeNull();
    expect(screen.getByText("색인된 내용 · 2조각")).toBeInTheDocument();
  });

  it("keeps the piece number when a piece has no sentence or would repeat the overview", async () => {
    open(
      preview({
        // An older document: the overview box still shows the first piece's sentence.
        // 옛 문서: 요약 칸에 아직 첫 조각의 문장이 보인다.
        description: "회원 자격 부분.",
        chunks: [
          { index: 0, locator: "p.1", text: "가상 본문 하나", context: "회원 자격 부분." },
          { index: 1, locator: "p.2", text: "가상 본문 둘", context: null },
          { index: 2, locator: null, text: "가상 본문 셋" },
        ],
      }),
    );
    expect(await screen.findByText("1번 조각 · p.1")).toBeInTheDocument();
    expect(screen.getByText("2번 조각 · p.2")).toBeInTheDocument();
    expect(screen.getByText("3번 조각")).toBeInTheDocument();
    expect(screen.getAllByText("회원 자격 부분.")).toHaveLength(1);
  });

  it("shows no line above the only piece of a one-piece file", async () => {
    open(
      preview({
        description: "가상 문서 요약입니다.",
        chunks: [{ index: 0, locator: "sec", text: "가상 본문", context: "문서 전체 부분." }],
      }),
    );
    expect(await screen.findByText("가상 본문")).toBeInTheDocument();
    expect(screen.queryByText("문서 전체 부분.")).toBeNull();
    expect(screen.queryByText(/번 조각/)).toBeNull();
  });
});

// Indexed text is shown as Markdown (운하 2027-01-01).
// 색인된 글은 마크다운으로 보인다 (운하 2027-01-01).
describe("FilePreviewPanel piece text", () => {
  const TEXT = [
    "# 가상 제목",
    "",
    "**굵은 글** 과 계정 @test\\_account",
    "",
    "| 항목 | 날짜 |",
    "| --- | --- |",
    "| 가상 행사<br>둘째 줄 | 2월 19일 |",
    "",
    "![가상 그림 설명](data:image/png;base64...)",
    "",
    "<u>밑줄 글</u> 과 [가상 링크](https://example.com/form)",
    "",
    "첫 줄",
    "둘째 줄",
  ].join("\n");

  it("renders tables, bold, headings and links instead of raw marks", async () => {
    open(preview({ chunks: [{ index: 0, locator: null, text: TEXT }] }));
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "항목" })).toBeInTheDocument();
    expect(screen.getByText("굵은 글").tagName).toBe("STRONG");
    // Headings inside a piece sit below the panel's h2 and h3.
    // 조각 안의 제목은 창의 h2·h3 아래에 온다.
    expect(screen.getByRole("heading", { level: 4, name: "가상 제목" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "가상 링크" });
    expect(link).toHaveAttribute("href", "https://example.com/form");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
    const shown = document.body.textContent ?? "";
    for (const mark of ["**", "| ---", "# 가상", "\\_", "<br>", "<u>", "data:image"]) {
      expect(shown).not.toContain(mark);
    }
    expect(shown).toContain("@test_account");
  });

  it("marks a picture's place and breaks lines where the parser wrote <br>", async () => {
    open(preview({ chunks: [{ index: 0, locator: null, text: TEXT }] }));
    const mark = await screen.findByText("그림");
    expect(mark).toHaveAttribute("title", "가상 그림 설명");
    expect(document.body.querySelector("img")).toBeNull();
    const cell = screen.getByRole("cell", { name: /가상 행사/ });
    expect(cell.querySelector("br")).not.toBeNull();
    expect(screen.getByText(/밑줄 글/)).toBeInTheDocument();
    // Lines inside one paragraph keep their breaks.
    // 한 문단 안의 줄은 줄바꿈을 그대로 둔다.
    expect(screen.getByText(/첫 줄/).closest("div")).toHaveClass("[&_p]:whitespace-pre-line");
  });

  it("breaks a line once, with no empty line after it", async () => {
    open(preview({ chunks: [{ index: 0, locator: null, text: "가상 하나<br>가상 둘  \n가상 셋" }] }));
    const paragraph = (await screen.findByText(/가상 하나/)).closest("p");
    expect(paragraph?.querySelectorAll("br")).toHaveLength(2);
    // A newline left after <br> would show as an empty line, since paragraphs keep newlines.
    // <br> 뒤에 줄바꿈 글자가 남으면, 문단이 줄바꿈을 그대로 보여 주므로 빈 줄로 보인다.
    expect(paragraph?.textContent).toBe("가상 하나가상 둘가상 셋");
  });
});
