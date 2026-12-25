import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

import { useSharedFiles } from "@/lib/use-shared-files";
import type { SharedFile } from "@/types/files";

import { SharedFilesShelf } from "./shared-files-shelf";

const LOGO: SharedFile = {
  id: "s-1",
  name: "테스트 로고.png",
  note: "지금 로고",
  ext: "png",
  size: 1_258_291,
  has_thumbnail: true,
  created_at: "2026-12-25T00:00:00Z",
};
const FORM: SharedFile = {
  id: "s-2",
  name: "테스트 신청서.hwp",
  note: null,
  ext: "hwp",
  size: 34_816,
  has_thumbnail: false,
  created_at: "2026-12-25T00:00:00Z",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The 공유 파일 shelf on 자료 (ADR-042, 운하 2026-12-25).
// 자료의 공유 파일 칸 (ADR-042, 운하 2026-12-25).
describe("SharedFilesShelf", () => {
  it("lists each file as its own download link with note, type and size", () => {
    render(<SharedFilesShelf files={[LOGO, FORM]} />);
    expect(screen.getByRole("heading", { name: "공유 파일" })).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/api/shared-files/s-1/download",
      "/api/shared-files/s-2/download",
    ]);
    for (const link of links) expect(link).toHaveAttribute("download");
    expect(links[0]).toHaveAccessibleName(/테스트 로고\.png.*내려받기/);
    expect(screen.getByText("지금 로고 · PNG · 1.2MB")).toBeInTheDocument();
    expect(screen.getByText("HWP · 34KB")).toBeInTheDocument();
  });

  it("shows the server thumbnail for pictures and the type icon otherwise", () => {
    const { container } = render(<SharedFilesShelf files={[LOGO, FORM]} />);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    // Same-origin, so the browser sends its login cookie with it.
    // 같은 출처라 브라우저가 로그인 쿠키를 함께 보낸다.
    expect(new URL(images[0].getAttribute("src")!, "http://localhost:3000").pathname).toBe(
      "/api/shared-files/s-1/thumbnail",
    );
    expect(images[0]).toHaveAttribute("alt", "");
    expect(screen.getByText("문서")).toHaveClass("sr-only");
  });

  it("falls back to the picture icon when the thumbnail cannot load", () => {
    const { container } = render(<SharedFilesShelf files={[LOGO]} />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("그림")).toHaveClass("sr-only");
  });
});

describe("useSharedFiles", () => {
  it("reads the shared list, and stays empty on errors or when turned off", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ files: [FORM] }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useSharedFiles(true));
    await waitFor(() => expect(result.current).toEqual([FORM]));
    expect(fetchMock).toHaveBeenCalledWith("/api/shared-files");

    fetchMock.mockClear();
    renderHook(() => useSharedFiles(false));
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(Response.json({ error: { code: "not_found" } }, { status: 404 }));
    const missing = renderHook(() => useSharedFiles(true));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(missing.result.current).toEqual([]);
  });
});
