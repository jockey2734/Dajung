import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_EXPORT_FORMAT,
  EXPORT_FORMATS,
  downloadPickedMessages,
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

  it("prefers the name the server sent", () => {
    expect(filenameFromDisposition('attachment; filename="chat-2026-12-25.md"', 1)).toBe("chat-2026-12-25.md");
  });
});

// 운하, 2027-01-01: Word, PDF, Markdown in that order; only Markdown is built.
// 운하 2027-01-01: Word, PDF, Markdown 순서. 지금은 Markdown만 만들어져 있다.
describe("export formats", () => {
  it("keeps the order and marks only Markdown ready", () => {
    expect(EXPORT_FORMATS.map((option) => option.id)).toEqual(["docx", "pdf", "md"]);
    expect(EXPORT_FORMATS.filter((option) => option.ready).map((option) => option.id)).toEqual(["md"]);
    expect(DEFAULT_EXPORT_FORMAT).toBe("md");
    expect(exportFormatLabel("md")).toBe("Markdown");
  });
});

describe("downloadPickedMessages", () => {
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
    await downloadPickedMessages("s1", ["m1", "m2"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions/s1/export",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ message_ids: ["m1", "m2"], format: "md" }),
      }),
    );
    expect(saved).toEqual(["chat-2027-01-01.md"]);
  });

  it("asks nothing when nothing is picked", async () => {
    const { fetchMock } = stubDownload(new Response("", { status: 200 }));
    await downloadPickedMessages("s1", []);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails loudly when the server refuses", async () => {
    const { saved } = stubDownload(new Response("", { status: 404 }));
    await expect(downloadPickedMessages("s1", ["m1"])).rejects.toThrow();
    expect(saved).toEqual([]);
  });
});
