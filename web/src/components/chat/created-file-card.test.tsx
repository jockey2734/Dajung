import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CreatedFileCard } from "@/components/chat/created-file-card";
import type { CreatedFile } from "@/lib/created-file";

const FILE: CreatedFile = {
  sessionId: "s1",
  messageId: "m1",
  title: "신입 부원 안내문",
  createdOn: "2027-01-01",
  formats: ["pdf", "docx"],
};

function stubPreview(text: string, ok = true) {
  const fetchMock = vi.fn(async () => new Response(text, { status: ok ? 200 : 404 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CreatedFileCard", () => {
  it("shows the title, the day it was made, and a download for each format in order", () => {
    stubPreview("");
    render(<CreatedFileCard file={FILE} />);
    expect(screen.getByText("신입 부원 안내문")).toBeInTheDocument();
    expect(screen.getByText("만든 날 2027-01-01")).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["PDF", "Word"]);
    expect(links[0]).toHaveAttribute("href", "/api/sessions/s1/messages/m1/file?format=pdf");
    expect(links[0]).toHaveAttribute("download");
    expect(links[0]).toHaveAccessibleName("신입 부원 안내문 PDF 파일 받기");
    expect(links[1]).toHaveAttribute("href", "/api/sessions/s1/messages/m1/file?format=docx");
  });

  it("shows only the formats the file has", () => {
    stubPreview("");
    render(<CreatedFileCard file={{ ...FILE, formats: ["docx"] }} />);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Word"]);
  });

  it("reads the preview only when it is opened, and once", async () => {
    const fetchMock = stubPreview("본문입니다.\n\n## 참고 자료\n\n1. 신입 안내.md (1쪽)");
    const user = userEvent.setup();
    render(<CreatedFileCard file={FILE} />);
    const toggle = screen.getByRole("button", { name: "신입 부원 안내문 미리 보기" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText("본문입니다.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "참고 자료" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/sessions/s1/messages/m1/file?format=md");

    await user.click(toggle);
    expect(screen.queryByText("본문입니다.")).not.toBeInTheDocument();
    await user.click(toggle);
    expect(await screen.findByText("본문입니다.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says so when the preview cannot be read, and tries again on the next open", async () => {
    const fetchMock = stubPreview("", false);
    const user = userEvent.setup();
    render(<CreatedFileCard file={FILE} />);
    const toggle = screen.getByRole("button", { name: "신입 부원 안내문 미리 보기" });

    await user.click(toggle);
    expect(await screen.findByRole("alert")).toHaveTextContent("미리 보기를 불러오지 못했어요.");
    await user.click(toggle);
    await user.click(toggle);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
