import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HallClient } from "@/components/hall/hall-client";
import type { HallOfFame, Inductee } from "@/types/hall-of-fame";

const base: Omit<Inductee, "name" | "monogram" | "category" | "title"> = {
  cohort: 10,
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
    { ...base, name: "부원 B", monogram: "부", category: "tea", title: "찻잎 사전", cohort: 11 },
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
    expect(first.getByText("10기")).toBeInTheDocument();
    expect(first.getByText("운영")).toBeInTheDocument();
    expect(first.getByText("새벽 동방 지킴이")).toBeInTheDocument();
    expect(within(card(/^부원 B/)).getByText("11기")).toBeInTheDocument();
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

describe("HallClient special cards (운하 2026-12-13)", () => {
  const special: HallOfFame = {
    inductees: [
      { ...base, name: "부원 C", monogram: "부", category: "operations", title: "첫 기수", cohort: 1, badge: "founder" },
      { ...base, name: "부원 D", monogram: "부", category: "operations", title: "만든 사람", cohort: 6, badge: "creator", summary: "직접 만들었다." },
      { ...base, name: "부원 E", monogram: "부", category: "operations", title: "회장", story: "한 해를 이끌었다." },
    ],
  };

  it("puts the badge where the category was, and hides pills for a single category", async () => {
    fetchMock.mockResolvedValue(Response.json(special));
    render(<HallClient />);
    await screen.findByRole("heading", { name: "명예의 전당" });

    expect(within(card(/^부원 C/)).getByText("창립")).toBeInTheDocument();
    expect(within(card(/^부원 C/)).queryByText("운영")).toBeNull();
    expect(within(card(/^부원 D/)).getByText("다정 AI 제작자")).toBeInTheDocument();
    expect(within(card(/^부원 E/)).getByText("운영")).toBeInTheDocument();
    expect(within(card(/^부원 E/)).getByText("자세히 보기 →")).toBeInTheDocument();
    expect(card(/^부원 D/)).toHaveClass("hall-holo-border");
    expect(screen.queryByRole("group", { name: "분류" })).toBeNull();
  });

  it("keeps the foil and gold dust for the creator's card alone", async () => {
    fetchMock.mockResolvedValue(Response.json(special));
    render(<HallClient />);
    await screen.findByRole("heading", { name: "명예의 전당" });

    expect(document.querySelectorAll("[data-foil]")).toHaveLength(1);
    expect(card(/^부원 D/).querySelector("[data-foil]")).not.toBeNull();
    expect(card(/^부원 D/).querySelectorAll("[data-seal-dust]")).toHaveLength(6);
    expect(card(/^부원 C/).querySelectorAll("[data-seal-dust]")).toHaveLength(0);
    expect(card(/^부원 D/).querySelector(".hall-circuit")).not.toBeNull();
  });

  it("plays the secret on a creator badge click without opening the card", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(Response.json(special));
    render(<HallClient />);
    await screen.findByRole("heading", { name: "명예의 전당" });

    expect(card(/^부원 D/).querySelector("[data-seal-burst]")).toBeNull();
    await user.click(within(card(/^부원 D/)).getByText("다정 AI 제작자"));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/^SYSTEM ARCHITECT · 다정 AI 설계 및 개발$/);
    expect(card(/^부원 D/).querySelector("[data-seal-burst]")).not.toBeNull();
    expect(document.body.querySelectorAll("[data-confetti] [data-particle]")).toHaveLength(28);
    const meteors = document.body.querySelectorAll("[data-meteors] [data-meteor]");
    expect(meteors.length).toBeGreaterThanOrEqual(10);
    expect(meteors.length).toBeLessThanOrEqual(14);
    expect(meteors[0].querySelector("img")?.getAttribute("src")).toBe("/icons/mascot-192.png");

    // The founder's badge is no secret: a click there still opens the card.
    // 창립 배지는 숨은 장치가 아니다: 거기를 눌러도 카드가 열린다.
    await user.click(within(card(/^부원 C/)).getByText("창립"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("draws each monogram as a seal whose mark follows the badge", async () => {
    fetchMock.mockResolvedValue(Response.json(special));
    render(<HallClient />);
    await screen.findByRole("heading", { name: "명예의 전당" });

    const seal = (name: RegExp) => card(name).querySelector("[data-seal]") as HTMLElement;
    expect(seal(/^부원 C/).dataset.seal).toBe("founder");
    expect(seal(/^부원 C/).querySelector('[data-seal-mark="crest"]')).not.toBeNull();
    expect(seal(/^부원 D/).querySelector('[data-seal-mark="code"]')).not.toBeNull();
    expect(seal(/^부원 E/).querySelector('[data-seal-mark="leaf"]')).not.toBeNull();
    expect(document.querySelectorAll("[data-seal-sheen]")).toHaveLength(1);
    expect(seal(/^부원 D/).querySelector("[data-seal-sheen]")).not.toBeNull();
    for (const name of [/^부원 C/, /^부원 D/, /^부원 E/]) {
      expect(seal(name).querySelector("[data-seal-stamp]")).toHaveTextContent("다정");
      expect(seal(name)).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("shows the badge and the story box, and walks everyone with ‹ › and arrow keys", async () => {
    fetchMock.mockResolvedValue(Response.json(special));
    const user = userEvent.setup();
    render(<HallClient />);
    await screen.findByRole("heading", { name: "명예의 전당" });

    await user.click(card(/^부원 D/));
    let dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("heading", { name: "부원 D" })).toBeInTheDocument();
    expect(dialog.getByText("다정 AI 제작자")).toBeInTheDocument();
    expect(within(dialog.getByRole("region", { name: "이야기" })).getByText("직접 만들었다.")).toBeInTheDocument();
    expect(dialog.getByText("2 / 3")).toBeInTheDocument();
    // The seal glow follows the badge: platinum for the creator (운하 2026-12-15).
    // 도장 뒤 빛은 배지를 따른다: 제작자는 플래티넘 (운하 2026-12-15).
    expect(document.querySelector("[data-medallion-glow]")).toHaveAttribute("data-medallion-glow", "platinum");

    await user.click(dialog.getByRole("button", { name: "다음 사람" }));
    dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("heading", { name: "부원 E" })).toBeInTheDocument();
    expect(within(dialog.getByRole("region", { name: "이야기" })).getByText("한 해를 이끌었다.")).toBeInTheDocument();
    expect(document.querySelector("[data-medallion-glow]")).toHaveAttribute("data-medallion-glow", "gold");

    await user.keyboard("{ArrowRight}");
    expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "부원 C" })).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("창립")).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "부원 E" })).toBeInTheDocument();
  });
});

