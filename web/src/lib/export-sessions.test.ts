import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_EXPORT_FORMAT,
  EXPORT_FORMATS,
  downloadPickedMessages,
  downloadSessions,
  downloadSessionsMarkdown,
  exportFormatLabel,
  filenameFromDisposition,
  kstDate,
} from "@/lib/export-sessions";

// Export file names use the Korean date (fixed 2026-12-25).
// 내보내기 파일 이름은 한국 날짜를 쓴다 (2026-12-25 고침).
describe("chat export file names", () => {
  it("uses the Korean date, not UTC, before 9 a.m. KST", () => {
    const earlyMorningKst = new Date("2026-12-25T23:30:00Z");
    expect(kstDate(earlyMorningKst)).toBe("2026-12-26");
    expect(filenameFromDisposition(null, 1, earlyMorningKst)).toBe("chat-2026-12-26.md");
    expect(filenameFromDisposition(null, 3, earlyMorningKst)).toBe("dajung-chats-2026-12-26.md");
  });

  it("ends the fallback name with the chosen format", () => {
    const day = new Date("2027-01-01T03:00:00Z");
    expect(filenameFromDisposition(null, 1, day, "docx")).toBe("chat-2027-01-01.docx");
    expect(filenameFromDisposition(null, 2, day, "docx")).toBe("dajung-chats-2027-01-01.docx");
  });

  it("prefers the name the server sent", () => {
    expect(filenameFromDisposition('attachment; filename="chat-2026-12-25.md"', 1)).toBe("chat-2026-12-25.md");
  });
});

// 운하, 2027-01-01: Word, PDF, Markdown in that order; Word and Markdown are built,
// and the pop-up starts on Word.
// 운하 2027-01-01: Word, PDF, Markdown 순서. Word와 Markdown이 만들어져 있고 팝업은
// Word에서 시작한다.
describe("export formats", () => {
  it("keeps the order, marks Word and Markdown ready, and starts on Word", () => {
    expect(EXPORT_FORMATS.map((option) => option.id)).toEqual(["docx", "pdf", "md"]);
    expect(EXPORT_FORMATS.filter((option) => option.ready).map((option) => option.id)).toEqual(["docx", "md"]);
    expect(DEFAULT_EXPORT_FORMAT).toBe("docx");
    expect(exportFormatLabel("docx")).toBe("Word");
    expect(exportFormatLabel("md")).toBe("Markdown");
  });
});

describe("downloads", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubDownload(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    return { fetchMock, saved };
  }

  it("posts the picked ids for that conversation and saves under the server's name", async () => {
    const { fetchMock, saved } = stubDownload(
      new Response("# 테스트", {
        status: 200,
        headers: { "content-disposition": 'attachment; filename="chat-2027-01-01.md"' },
      }),
    );
    await downloadPickedMessages("s1", ["m1", "m2"], "md");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions/s1/export",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ message_ids: ["m1", "m2"], format: "md" }),
      }),
    );
    expect(saved).toEqual(["chat-2027-01-01.md"]);
  });

  it("posts the picked ids with the chosen format", async () => {
    const { fetchMock, saved } = stubDownload(
      new Response("PK", {
        status: 200,
        headers: { "content-disposition": 'attachment; filename="chat-2027-01-01.docx"' },
      }),
    );
    await downloadPickedMessages("s1", ["m1"], "docx");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions/s1/export",
      expect.objectContaining({ body: JSON.stringify({ message_ids: ["m1"], format: "docx" }) }),
    );
    expect(saved).toEqual(["chat-2027-01-01.docx"]);
  });

  it("downloads a whole conversation in the chosen format", async () => {
    const { fetchMock, saved } = stubDownload(
      new Response("PK", {
        status: 200,
        headers: { "content-disposition": 'attachment; filename="chat-2027-01-01.docx"' },
      }),
    );
    await downloadSessions(["s1"], "docx");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions/export",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ session_ids: ["s1"], format: "docx" }),
      }),
    );
    expect(saved).toEqual(["chat-2027-01-01.docx"]);
  });

  it("keeps the 개인 페이지 export of several conversations Markdown", async () => {
    const { fetchMock, saved } = stubDownload(new Response("# 테스트", { status: 200 }));
    await downloadSessionsMarkdown(["s1", "s2"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions/export",
      expect.objectContaining({ body: JSON.stringify({ session_ids: ["s1", "s2"], format: "md" }) }),
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatch(/^dajung-chats-\d{4}-\d{2}-\d{2}\.md$/);
  });

  it("asks nothing when nothing is picked", async () => {
    const { fetchMock } = stubDownload(new Response("", { status: 200 }));
    await downloadPickedMessages("s1", [], "md");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails loudly when the server refuses", async () => {
    const { saved } = stubDownload(new Response("", { status: 404 }));
    await expect(downloadPickedMessages("s1", ["m1"], "docx")).rejects.toThrow();
    expect(saved).toEqual([]);
  });
});
