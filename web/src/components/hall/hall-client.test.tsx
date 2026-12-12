import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HallClient } from "@/components/hall/hall-client";
import type { HallOfFame, Inductee } from "@/types/hall-of-fame";

const base: Omit<Inductee, "name" | "monogram" | "category" | "title"> = {
  joined: "2024-1",
  summary: "한 줄 소개",
  story: "",
  featured: false,
  achievements: [],
  tributes: [],
  links: [],
};

const hall: HallOfFame = {
  inductees: [
    {
      ...base,
      name: "부원 A",
      monogram: "차",
      category: "operations",
      title: "새벽 동방 지킴이",
      story: "아무도 시키지 않았는데 매주 동방을 정리했다.",
      featured: true,
      achievements: [{ label: "동방 대청소", value: "12회" }],
      tributes: [{ quote: "이 사람 없었으면 동방도 없었다", by: "24-2 집행부" }],
      links: [
        { label: "2024년 연혁 보기", href: "/history" },
        { label: "기사", href: "https://example.com/a" },
      ],
    },
    { ...base, name: "부원 B", monogram: "부", category: "tea", title: "찻잎 사전", joined: "2025-2" },
  ],
};

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("IntersectionObserver", NoopObserver);
  fetchMock.mockResolvedValue(Response.json(hall));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const card = (name: RegExp) => screen.getByRole("button", { name });

describe("HallClient (명예의 전당, 2026-12-12)", () => {
  it("shows the hero and one card per person with monogram, semester and title", async () => {
    render(<HallClient />);

    expect(await screen.findByRole("heading", { name: "명예의 전당" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/hall-of-fame");
    const first = within(card(/^부원 A · 새벽 동방 지킴이/));
    expect(first.getByText("24-1 입부")).toBeInTheDocument();
    expect(first.getByText("운영")).toBeInTheDocument();
    expect(first.getByText("새벽 동방 지킴이")).toBeInTheDocument();
    expect(within(card(/^부원 B/)).getByText("25-2 입부")).toBeInTheDocument();
  });

  it("offers only the categories someone is in, and filters the cards", async () => {
    const user = userEvent.setup();
    render(<HallClient />);
    await screen.findByRole("heading", { name: "명예의 전당" });

    const pills = within(screen.getByRole("group", { name: "분류" }));
    expect(pills.getAllByRole("button").map((b) => b.textContent)).toEqual(["전체", "운영", "차·커피"]);

    await user.click(pills.getByRole("button", { name: "차·커피" }));
    expect(pills.getByRole("button", { name: "차·커피" })).toHaveAttribute("aria-pressed", "true");
    // The leaving card plays its exit animation before it is removed.
    // 빠지는 카드는 사라지는 움직임을 마친 뒤 없어진다.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^부원 A/ })).not.toBeInTheDocument(),
    );
    expect(card(/^부원 B/)).toBeInTheDocument();
  });

  it("opens the story with achievements, tributes and links, and closes on ESC", async () => {
    const user = userEvent.setup();
    render(<HallClient />);
    await screen.findByRole("heading", { name: "명예의 전당" });

    await user.click(card(/^부원 A/));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("heading", { name: "부원 A" })).toBeInTheDocument();
    expect(dialog.getByText("아무도 시키지 않았는데 매주 동방을 정리했다.")).toBeInTheDocument();
    expect(dialog.getByText("12회")).toBeInTheDocument();
    expect(dialog.getByText("이 사람 없었으면 동방도 없었다")).toBeInTheDocument();
    expect(dialog.getByText("— 24-2 집행부")).toBeInTheDocument();
    expect(dialog.getByRole("link", { name: "2024년 연혁 보기" })).toHaveAttribute("href", "/history");
    const outside = dialog.getByRole("link", { name: "기사" });
    expect(outside).toHaveAttribute("target", "_blank");
    expect(outside).toHaveAttribute("rel", "noopener noreferrer");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says so while the hall is empty", async () => {
    fetchMock.mockResolvedValue(Response.json({ inductees: [] }));
    render(<HallClient />);
    expect(await screen.findByText("아직 명예의 전당이 비어 있습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "분류" })).not.toBeInTheDocument();
  });

  it("says so when the file cannot be read", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    render(<HallClient />);
    expect(await screen.findByRole("alert")).toHaveTextContent("명예의 전당을 불러오지 못했습니다.");
  });
});
