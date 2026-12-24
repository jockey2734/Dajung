import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GuideClips } from "./guide-clips";

const clips = [{ file: "export-chat", title: "대화를 Markdown으로 내보내기", seconds: 6 }];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reducedMotion = (matches: boolean) =>
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );

const open = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "대화를 Markdown으로 내보내기 6초 영상" }));
  const dialog = screen.getByRole("dialog", { name: "대화를 Markdown으로 내보내기" });
  return { user, dialog, video: dialog.querySelector("video") as HTMLVideoElement };
};

describe("GuideClips (운하 2026-12-24)", () => {
  it("shows a small tile per clip and loads no video until it is pressed", () => {
    const { container } = render(<GuideClips clips={clips} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "/media/guide/export-chat-thumb.jpg");
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
    expect(document.querySelector("video")).toBeNull();
  });

  it("opens the clip large with controls, Korean captions and its poster", async () => {
    render(<GuideClips clips={clips} />);
    const { dialog, video } = await open();
    expect(within(dialog).getByText(/소리 없는 휴대폰 화면이에요/)).toBeInTheDocument();
    expect(video).toHaveAttribute("src", "/media/guide/export-chat.mp4");
    expect(video).toHaveAttribute("poster", "/media/guide/export-chat-poster.jpg");
    expect(video).toHaveAttribute("controls");
    expect(video).toHaveAttribute("playsinline");
    expect(video.muted).toBe(true);
    // Opening is the reader's own press, so it plays and loops.
    // 여는 것이 직접 누른 것이라 바로 재생하고 되풀이한다.
    expect(video).toHaveAttribute("autoplay");
    expect(video).toHaveAttribute("loop");
    const track = video.querySelector("track");
    expect(track).toHaveAttribute("kind", "captions");
    expect(track).toHaveAttribute("srclang", "ko");
    expect(track).toHaveAttribute("src", "/media/guide/export-chat.vtt");
    expect(track).toHaveAttribute("default");
  });

  it("waits for play and does not loop with reduced motion", async () => {
    reducedMotion(true);
    render(<GuideClips clips={clips} />);
    const { video } = await open();
    expect(video).not.toHaveAttribute("autoplay");
    expect(video).not.toHaveAttribute("loop");
    expect(video).toHaveAttribute("preload", "metadata");
  });

  it("closes with Escape and gives focus back to the tile", async () => {
    reducedMotion(false);
    render(<GuideClips clips={clips} />);
    const { user } = await open();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /6초 영상$/ })).toHaveFocus();
  });
});
