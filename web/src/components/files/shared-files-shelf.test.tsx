import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";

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
  it("downloads a document at once and shows note, type and size", () => {
    render(<SharedFilesShelf files={[LOGO, FORM]} />);
    expect(screen.getByRole("heading", { name: "공유 파일" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /테스트 신청서\.hwp.*내려받기/ });
    expect(link).toHaveAttribute("href", "/api/shared-files/s-2/download");
    expect(link).toHaveAttribute("download");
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

  // A picture opens large first (운하 2027-01-01).
  // 그림은 먼저 크게 열린다 (운하 2027-01-01).
  it("opens a picture large, with its original one button away", async () => {
    render(<SharedFilesShelf files={[LOGO]} />);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /테스트 로고\.png.*크게 보기/ }));

    const dialog = within(screen.getByRole("dialog", { name: "테스트 로고.png" }));
    const picture = dialog.getByRole("img", { name: "테스트 로고.png, 지금 로고" });
    expect(picture.getAttribute("src")).toContain("/api/shared-files/s-1/preview");
    expect(dialog.getByRole("status")).toHaveTextContent("불러오는 중");
    fireEvent.load(picture);
    await waitFor(() => expect(dialog.queryByRole("status")).toBeNull());
    const link = dialog.getByRole("link", { name: "원본 내려받기" });
    expect(link).toHaveAttribute("href", "/api/shared-files/s-1/download");
    expect(link).toHaveAttribute("download");
  });

  it("still offers the original when the large picture cannot load", () => {
    render(<SharedFilesShelf files={[LOGO]} />);
    fireEvent.click(screen.getByRole("button", { name: /크게 보기/ }));
    fireEvent.error(screen.getByRole("img", { name: /테스트 로고/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("그림을 불러오지 못했습니다");
    expect(screen.getByRole("link", { name: "원본 내려받기" })).toBeInTheDocument();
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
