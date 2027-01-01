import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TUTORIAL_KEY } from "@/lib/tutorial";
import { TutorialReplayButton } from "./tutorial-replay-button";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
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

  // 운하, 2027-01-01: with a chat open in the tab the tutorial did not show.
  // 운하 2027-01-01: 탭에 대화가 열려 있으면 튜토리얼이 뜨지 않았다.
  it("forgets the chat this tab had open, so the tutorial lands on a new chat", () => {
    window.sessionStorage.setItem("dajung.activeSession", "s1");
    render(<TutorialReplayButton />);
    fireEvent.click(screen.getByRole("link", { name: "튜토리얼 다시 보기" }));
    expect(window.sessionStorage.getItem("dajung.activeSession")).toBeNull();
  });
});
