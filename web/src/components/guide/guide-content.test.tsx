import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GuideContent } from "./guide-content";
import type { SupportContact } from "@/lib/support";

afterEach(() => {
  cleanup();
});

// Fake contact — the real one lives only in the server's .env.
// 가짜 연락처 — 실제 값은 서버 .env에만 있다.
const contact: SupportContact = {
  name: "테스트학과 00학번 홍길동",
  email: "help@example.com",
  phone: "010-1234-5678",
  issuesUrl: "https://example.com/issues",
};

const heading = (name: string) => screen.queryByRole("heading", { name });
const topics = () =>
  within(screen.getByRole("group", { name: "주제" }))
    .getAllByRole("button")
    .map((b) => b.textContent);

describe("GuideContent (2026-12-13)", () => {
  it("shows the member's role badge, marks their column and hides admin", () => {
    render(<GuideContent role="member" contact={contact} />);
    expect(screen.getByText("내 역할 · 일반 부원")).toBeInTheDocument();
    const mine = document.querySelector("[data-mine]");
    expect(mine).toHaveTextContent(/^일반 부원나/);
    // Everyone sees all three columns.
    // 모두 세 칸을 다 본다.
    expect(screen.getByText("회장·운영자")).toBeInTheDocument();
    expect(topics()).toEqual(["전체 보기", "질문하기", "찻장·자료·정보", "연혁·명예의 전당·활동 기록", "내 정보"]);
    expect(heading("관리")).not.toBeInTheDocument();
    expect(heading("자료")).not.toBeInTheDocument();
  });

  it("shows a live [1] example and the quota callout", () => {
    render(<GuideContent role="staff" contact={contact} />);
    expect(screen.getByRole("button", { name: "[1]" })).toBeInTheDocument();
    expect(screen.getByText(/자정에 다시 채워지고/).closest("[data-tone]")).toHaveAttribute(
      "data-tone",
      "info",
    );
    expect(screen.getByText(/올린 자료를 지울 수 없습니다/).closest("[data-tone]")).toHaveAttribute(
      "data-tone",
      "caution",
    );
  });

  it("filters cards by topic tab", async () => {
    const user = userEvent.setup();
    render(<GuideContent role="president" contact={contact} />);
    await user.click(screen.getByRole("button", { name: "관리" }));
    expect(heading("관리")).toBeInTheDocument();
    expect(heading("질문하기")).not.toBeInTheDocument();
    expect(screen.getByText(/통과번호:/)).toBeInTheDocument();
    expect(screen.queryByText(/시스템:/)).not.toBeInTheDocument();
  });

  it("searches across every topic, keeps matching lines, and clears", async () => {
    const user = userEvent.setup();
    render(<GuideContent role="owner" contact={contact} />);
    await user.click(screen.getByRole("button", { name: "관리" }));
    await user.type(screen.getByRole("searchbox", { name: "안내 검색" }), "메모리");
    // Tabs stay (they are the sheet's top edge) with 전체 보기 selected.
    // 탭은 남는다(종이의 윗변) — 전체 보기가 선택된 채로.
    expect(screen.getByRole("button", { name: "전체 보기" })).toHaveAttribute("aria-pressed", "true");
    expect(heading("내 정보")).toBeInTheDocument();
    expect(screen.queryByText(/별명과 비밀번호/)).not.toBeInTheDocument();
    expect(heading("관리")).not.toBeInTheDocument();

    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "없는기능");
    expect(screen.getByText(/‘없는기능’에 맞는 안내가 없습니다/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(heading("질문하기")).toBeInTheDocument();
  });

  it("shows no role badge when the role is unknown", () => {
    render(<GuideContent role={null} contact={contact} />);
    expect(screen.queryByText(/내 역할/)).not.toBeInTheDocument();
    expect(document.querySelector("[data-mine]")).toBeNull();
    expect(heading("자료")).toBeInTheDocument();
    expect(heading("관리")).not.toBeInTheDocument();
  });
});

describe("GuideContent support card", () => {
  it("ends with tappable email, phone and issues links", () => {
    render(<GuideContent role="member" contact={contact} />);
    expect(heading("문의")).toBeInTheDocument();
    expect(screen.getByText("테스트학과 00학번 홍길동")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "help@example.com" })).toHaveAttribute(
      "href",
      "mailto:help@example.com",
    );
    expect(screen.getByRole("link", { name: "010-1234-5678" })).toHaveAttribute(
      "href",
      "tel:+821012345678",
    );
    const issues = screen.getByRole("link", { name: /GitHub Issues/ });
    expect(issues).toHaveAttribute("href", "https://example.com/issues");
    expect(issues).toHaveAttribute("target", "_blank");
    expect(screen.getByText(/공개 페이지.*개인정보/)).toBeInTheDocument();
  });

  it("falls back to asking 집행부 when no contact is configured", () => {
    render(<GuideContent role="staff" contact={null} />);
    expect(screen.getByText(/집행부에 문의/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /GitHub Issues/ })).not.toBeInTheDocument();
  });
});

// Every link inside a tile card (the stretched title link).
// 타일 카드 안의 링크 전부 (카드를 덮는 제목 링크).
const tileHrefs = () =>
  [...document.querySelectorAll("[data-guide-tile] a")].map((link) => link.getAttribute("href"));

// 운하 2026-12-15: themed icon badges, tile links only to pages the role can open,
// example pills that fill the chat unsent, and bold lead-ins.
// 운하 2026-12-15: 테마 색 아이콘 배지, 역할이 열 수 있는 페이지만 타일 링크,
// 보내지 않고 채팅을 채우는 예시 알약, 굵은 앞 낱말.
describe("GuideContent actions (2026-12-15)", () => {
  it("tints each badge with its page theme", () => {
    render(<GuideContent role="staff" contact={contact} />);
    expect(document.querySelector('[data-guide-badge="pantry"]')).toHaveAttribute("data-page", "pantry");
    expect(document.querySelector('[data-guide-badge="files"]')).toHaveAttribute("data-page", "files");
    expect(document.querySelector('[data-guide-badge="info"]')).toHaveAttribute("data-page", "info");
  });

  it("links only to pages a member can open", () => {
    render(<GuideContent role="member" contact={contact} />);
    const hrefs = tileHrefs();
    expect(hrefs).toContain("/pantry");
    expect(hrefs).toContain("/history");
    expect(hrefs).not.toContain("/files");
    expect(hrefs).not.toContain("/info");
    expect(hrefs).not.toContain("/admin");
  });

  it("gives staff the 자료·정보 links but not 관리", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const hrefs = tileHrefs();
    expect(hrefs).toEqual(expect.arrayContaining(["/files", "/info", "/pantry", "/me"]));
    expect(hrefs).not.toContain("/admin");
  });

  it("opens the chat with a checked example filled in", () => {
    render(<GuideContent role="member" contact={contact} />);
    const pill = screen.getByRole("link", { name: "녹차는 몇 도 물에 우려요?" });
    expect(pill).toHaveAttribute("href", `/chat?ask=${encodeURIComponent("녹차는 몇 도 물에 우려요?")}`);
  });

  it("bolds the keyword before the colon", () => {
    render(<GuideContent role="owner" contact={contact} />);
    expect(screen.getByText("계정:").tagName).toBe("STRONG");
  });
});

// Bento hub (운하 2026-12-15): every section is its own rounded card in a grid,
// 질문하기 and 관리 span both columns, and the tabs stand apart above it.
// 벤토 허브 (운하 2026-12-15): 섹션마다 둥근 카드 하나, 질문하기와 관리는 두 칸,
// 탭은 격자 위에 따로.
describe("GuideContent bento (2026-12-15)", () => {
  it("renders each section as its own card, ask and admin full width", () => {
    render(<GuideContent role="owner" contact={contact} />);
    const grid = document.querySelector("[data-guide-grid]");
    const sections = [...(grid?.querySelectorAll(":scope > section") ?? [])];
    expect(sections.length).toBeGreaterThan(4);
    for (const section of sections) expect(section).toHaveClass("rounded-2xl", "border");
    const span = (id: string) => document.querySelector(`[aria-labelledby="guide-${id}"]`);
    expect(span("ask")).toHaveClass("md:col-span-2");
    expect(span("admin")).toHaveClass("md:col-span-2");
    expect(span("pantry")).not.toHaveClass("md:col-span-2");
  });
});

// Tiles, labelled tips, one playground and one strip (운하 improve.md, 2026-12-15).
// 타일, 소제목 붙은 팁, 놀이 패널 하나, 안내 띠 하나 (운하 improve.md, 2026-12-15).
describe("GuideContent tiles (improve.md, 2026-12-15)", () => {
  it("makes each openable card one link tile named by its title, with no 바로 가기 text", () => {
    render(<GuideContent role="owner" contact={contact} />);
    expect(screen.queryByText(/바로 가기/)).not.toBeInTheDocument();
    const pantry = document.querySelector('[aria-labelledby="guide-pantry"]');
    expect(pantry).toHaveAttribute("data-guide-tile");
    expect(within(pantry as HTMLElement).getByRole("link", { name: "찻장" })).toHaveAttribute("href", "/pantry");
    expect(pantry?.querySelector("[data-guide-arrow]")).not.toBeNull();
    expect(tileHrefs()).toContain("/admin");
    // The hover lift only runs when motion is allowed.
    // hover 때 들림은 움직임이 허용될 때만.
    expect(pantry?.className).toMatch(/motion-safe:hover:-translate-y/);
    expect(pantry?.className).not.toMatch(/(^|\s)hover:-translate-y/);
    // 질문하기 is not a tile.
    // 질문하기는 타일이 아니다.
    expect(document.querySelector('[aria-labelledby="guide-ask"]')).not.toHaveAttribute("data-guide-tile");
  });

  it("puts a bold sub-label above each 질문하기 tip, without list dots", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const tips = document.querySelector("[data-guide-tips]") as HTMLElement;
    const labels = [...tips.querySelectorAll("strong")].map((label) => label.textContent);
    expect(labels).toEqual(["구체적으로 질문하기", "근거 [1] 확인", "답이 없을 때", "파일 첨부", "지난 대화 관리"]);
    expect(tips).not.toHaveClass("list-disc");
    expect(within(tips).getByText(/구체적으로 쓸수록 답이 정확해집니다/)).toBeInTheDocument();
  });

  it("holds the [1] demo and the example chips in one playground panel", () => {
    render(<GuideContent role="member" contact={contact} />);
    const panels = document.querySelectorAll("[data-guide-playground]");
    expect(panels).toHaveLength(1);
    const panel = panels[0] as HTMLElement;
    expect(within(panel).getByRole("button", { name: "[1]" })).toBeInTheDocument();
    expect(within(panel).getByText("눌러서 채팅에서 해 보기")).toBeInTheDocument();
    expect(screen.getByText("사진 첨부")).toBeInTheDocument();
  });

  it("merges the two 질문하기 notes into one strip", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const strips = document.querySelectorAll("[data-guide-strip]");
    expect(strips).toHaveLength(1);
    const notes = strips[0].querySelectorAll("[data-tone]");
    expect(notes).toHaveLength(2);
    expect(notes[0]).toHaveTextContent(/자정에 다시 채워지고/);
    expect(notes[1]).toHaveTextContent(/로컬 모델이 연달아 실패하면/);
  });

  it("draws one hairline under the whole tab and search row", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const bar = document.querySelector("[data-guide-toolbar]");
    expect(bar).toHaveClass("border-b", "border-hairline");
    expect(bar).toContainElement(screen.getByRole("searchbox", { name: "안내 검색" }));
  });
});
