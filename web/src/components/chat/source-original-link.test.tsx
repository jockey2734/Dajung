import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { CitationBadge } from "@/components/chat/citation-badge";
import { SourceChips } from "@/components/chat/source-chips";
import type { DocCitation } from "@/lib/chat-types";
import { SourceOriginalsProvider } from "@/lib/source-originals";

const CITATION: DocCitation = {
  kind: "doc",
  marker: 1,
  source_file: "부스 안내.pdf",
  locator: "2쪽",
  category: "행사",
  semester: "2026-1",
  snippet: "부스 준비",
};
const ENTRY = {
  doc_id: "doc 1",
  source_file: "부스 안내.pdf",
  doc_type: "event",
  semester: "2026-1",
  restricted: false,
  chunk_count: 2,
  curated: false,
};

// `ok: false` answers 503. Each test asks about one file, so one preview is enough.
// `ok: false`면 503. 테스트마다 파일 하나만 물어서 미리 보기도 하나면 된다.
function stubApi(files: object[], preview: object = { locked: false, downloadable: true }, ok = true) {
  const fetchMock = vi.fn(async (url: string) =>
    Response.json(url === "/api/files" ? { files } : preview, { status: ok ? 200 : 503 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function openBadge(enabled = true) {
  render(
    <SourceOriginalsProvider enabled={enabled}>
      <CitationBadge citation={CITATION} onMarkWrong={vi.fn()} />
    </SourceOriginalsProvider>,
  );
  fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
}

const LINK = { name: "부스 안내.pdf 원본 받기" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("원본 받기 in a source card", () => {
  it("asks only when a card opens, then links the original", async () => {
    const fetchMock = stubApi([ENTRY]);
    render(
      <SourceOriginalsProvider enabled>
        <CitationBadge citation={CITATION} onMarkWrong={vi.fn()} />
      </SourceOriginalsProvider>,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });

    const link = await screen.findByRole("link", LINK);
    expect(link).toHaveAttribute("href", "/api/files/doc%201/download");
    expect(link).toHaveAttribute("download");
    // It comes after 안 맞아요, so that button stays where it was.
    // 안 맞아요 뒤에 붙으므로 그 버튼은 제자리에 있다.
    const mark = screen.getByRole("button", { name: "안 맞아요" });
    expect(mark.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows in the chip card too, and looks a file up once", async () => {
    const fetchMock = stubApi([ENTRY]);
    render(
      <SourceOriginalsProvider enabled>
        <CitationBadge citation={CITATION} />
        <SourceChips citations={[CITATION]} />
      </SourceOriginalsProvider>,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    await screen.findByRole("link", LINK);
    fireEvent.pointerDown(screen.getByRole("button", { name: /^출처/ }), { pointerType: "touch" });
    await waitFor(() => expect(screen.getAllByRole("link", LINK).length).toBeGreaterThan(0));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never asks for a normal member, nor outside the chat", async () => {
    const fetchMock = stubApi([ENTRY]);
    openBadge(false);
    await screen.findByRole("button", { name: "안 맞아요" });
    cleanup();
    render(<CitationBadge citation={CITATION} onMarkWrong={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    await screen.findByRole("button", { name: "안 맞아요" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each([
    ["a curated note", [{ ...ENTRY, curated: true }], undefined, 1],
    ["a file that is not listed", [], undefined, 1],
    ["two files with the same name", [ENTRY, { ...ENTRY, doc_id: "doc 2" }], undefined, 1],
    ["a locked file", [ENTRY], { locked: true, downloadable: true }, 2],
    ["a file missing on the server", [ENTRY], { locked: false, downloadable: false }, 2],
  ])("offers nothing for %s", async (_, files, preview, calls) => {
    const fetchMock = stubApi(files, preview);
    openBadge();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(calls));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("asks again with the next card after a failure", async () => {
    const failing = stubApi([ENTRY], undefined, false);
    const chat = (key: string) => (
      <SourceOriginalsProvider enabled>
        <CitationBadge key={key} citation={CITATION} onMarkWrong={vi.fn()} />
      </SourceOriginalsProvider>
    );
    // The provider stays; a new key gives a new card, as a second opening does.
    // 프로바이더는 그대로 두고, 새 key로 카드만 새로 연다.
    const { rerender } = render(chat("first"));
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("link")).toBeNull();

    stubApi([ENTRY]);
    rerender(chat("second"));
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    expect(await screen.findByRole("link", LINK)).toBeInTheDocument();
  });
});
