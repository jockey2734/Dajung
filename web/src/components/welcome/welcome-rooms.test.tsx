import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ROOM_LINES, WelcomeRooms, welcomeRooms } from "./welcome-rooms";

afterEach(() => {
  cleanup();
});

describe("welcomeRooms", () => {
  it("gives members the four rooms they can open", () => {
    expect(welcomeRooms("member").map(({ href }) => href)).toEqual([
      "/chat",
      "/pantry",
      "/activities",
      "/history",
    ]);
  });

  it("gives staff and an unknown role all six rooms", () => {
    expect(welcomeRooms("staff")).toHaveLength(6);
    expect(welcomeRooms(null)).toHaveLength(6);
  });
});

describe("WelcomeRooms", () => {
  it("links each tile straight into its room, in that page's tea colour", () => {
    render(<WelcomeRooms role="member" id="rooms" />);
    const list = screen.getByRole("list");
    const pantry = within(list).getByRole("link", { name: /찻장/ });
    expect(pantry).toHaveAttribute("href", "/pantry");
    expect(pantry).toHaveAttribute("data-page", "pantry");
    expect(pantry).toHaveTextContent(ROOM_LINES["/pantry"]);
  });

  it("sets four tiles 2 by 2 and six tiles 3 across on wide screens", () => {
    const { container, rerender } = render(<WelcomeRooms role="member" id="rooms" />);
    expect(container.querySelector("[data-room-grid]")).not.toHaveClass("sm:grid-cols-3");
    rerender(<WelcomeRooms role="president" id="rooms" />);
    expect(container.querySelector("[data-room-grid]")).toHaveClass("sm:grid-cols-3");
  });

  it("titles the section and offers 들어가기 to chat again", () => {
    render(<WelcomeRooms role="member" id="rooms" />);
    expect(screen.getByRole("heading", { level: 2, name: "방 둘러보기" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "들어가기" })).toHaveAttribute("href", "/chat");
  });
});
