import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TUTORIAL_KEY } from "@/lib/tutorial";
import { TutorialReplayButton } from "./tutorial-replay-button";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("TutorialReplayButton (운하 brief, 2026-12-23)", () => {
  it("clears this device's mark and opens the tutorial on the chat", () => {
    window.localStorage.setItem(TUTORIAL_KEY, "done");
    render(<TutorialReplayButton />);
    const link = screen.getByRole("link", { name: "튜토리얼 다시 보기" });
    expect(link).toHaveAttribute("href", "/chat?tutorial=1");
    fireEvent.click(link);
    expect(window.localStorage.getItem(TUTORIAL_KEY)).toBeNull();
  });
});
