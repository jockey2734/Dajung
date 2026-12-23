import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WELCOME_COOKIE, welcomeDayKey } from "@/lib/welcome";
import { WelcomeHero } from "./welcome-hero";

// motion caches the reduced-motion answer from the first render, so tests set it here.
// motion은 첫 렌더의 동작 줄이기 값을 캐시하므로 테스트는 여기서 정한다.
let reducedMotion = false;
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  useReducedMotion: () => reducedMotion,
}));

// matchMedia answering the given queries as matching; others do not.
// 주어진 쿼리만 맞다고 답하는 matchMedia.
function media(matching: string[]) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: matching.some((m) => query.includes(m)),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  document.cookie = `${WELCOME_COOKIE}=; Max-Age=0; Path=/`;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  reducedMotion = false;
});

describe("WelcomeHero", () => {
  it("greets with the club's name and goes into chat", () => {
    media([]);
    render(<WelcomeHero roomsId="rooms" />);
    expect(screen.getByRole("heading", { level: 1, name: "다정 AI" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "들어가기" })).toHaveAttribute("href", "/chat");
  });

  it("marks today's welcome as seen on this device", () => {
    media([]);
    render(<WelcomeHero roomsId="rooms" />);
    expect(document.cookie).toContain(`${WELCOME_COOKIE}=${welcomeDayKey()}`);
  });

  it("keeps the scene decorative, with 茶正多情 at the back", () => {
    media([]);
    const { container } = render(<WelcomeHero roomsId="rooms" />);
    const scene = container.querySelector("[data-tea-scene]");
    expect(scene).toHaveAttribute("aria-hidden");
    expect(scene).toHaveClass("pointer-events-none");
    expect(container.querySelector("[data-hanja-line]")).toHaveTextContent("茶正多情");
  });

  it("lets the steam drift only under motion-safe, and the stop button holds it", () => {
    media([]);
    const { container } = render(<WelcomeHero roomsId="rooms" />);
    const strands = [...container.querySelectorAll("[data-steam-strand]")];
    expect(strands).toHaveLength(3);
    expect(strands[0]).toHaveClass("motion-safe:animate-steam-rise");
    const stop = screen.getByRole("button", { name: "김 움직임 멈추기" });
    expect(stop).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(stop);
    expect(stop).toHaveAttribute("aria-pressed", "true");
    expect(strands[0]).toHaveClass("[animation-play-state:paused]");
  });

  it("stays still with reduced motion: no tilt, and CSS hides the stop button", () => {
    media(["pointer: fine"]);
    reducedMotion = true;
    const { container } = render(<WelcomeHero roomsId="rooms" />);
    expect(container.querySelector("[data-tea-scene-tilt]")?.getAttribute("style") ?? "").not.toMatch(
      /rotate/,
    );
    expect(screen.getByRole("button", { name: "김 움직임 멈추기" })).toHaveClass("motion-reduce:hidden");
  });

  it("scrolls down to the rooms", () => {
    media([]);
    const rooms = document.createElement("section");
    rooms.id = "rooms";
    rooms.scrollIntoView = vi.fn();
    document.body.append(rooms);
    render(<WelcomeHero roomsId="rooms" />);
    fireEvent.click(screen.getByRole("button", { name: "방 둘러보기로 내려가기" }));
    expect(rooms.scrollIntoView).toHaveBeenCalled();
    rooms.remove();
  });
});
