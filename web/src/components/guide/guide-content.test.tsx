import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GuideContent } from "./guide-content";
import { CURRENT_RELEASE, RELEASES } from "@/lib/updates";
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
const contents = () =>
  within(screen.getByRole("navigation", { name: "안내 목차" }))
    .getAllByRole("link")
    .map((link) => link.textContent);

describe("GuideContent (2026-12-13)", () => {
  it("shows the member's role badge, marks their column and hides admin", () => {
    render(<GuideContent role="member" contact={contact} />);
    expect(screen.getByText("내 역할 · 일반 부원")).toBeInTheDocument();
    const mine = document.querySelector("[data-mine]");
    expect(mine).toHaveTextContent(/^일반 부원나/);
    // Everyone sees all three columns.
    // 모두 세 칸을 다 본다.
    expect(screen.getByText("회장·운영자")).toBeInTheDocument();
    expect(contents()).toEqual(["새로 생긴 것", "역할별 할 수 있는 일", "질문하기", "찻장·자료·정보", "연혁·활동", "내 정보", "문의"]);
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

  // Dark mode (운하 brief, 2026-12-16): cautions read through tokens that turn light
  // amber in dark, not a fixed dark brown that vanished on walnut.
  // 다크 모드 (운하 브리프, 2026-12-16): 주의 문구는 어둠에서 밝은 호박색이 되는 토큰을
  // 쓴다. 호두색 위에서 사라지던 고정 짙은 갈색이 아니다.
  it("colours caution notes with the caution tokens, no raw hex", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const caution = screen.getByText(/올린 자료를 지울 수 없습니다/).closest("[data-tone]") as HTMLElement;
    expect(caution.className).toContain("text-caution-ink");
    expect(caution.querySelector("svg")?.getAttribute("class")).toContain("text-caution-icon");
    for (const note of document.querySelectorAll("[data-tone]")) {
      expect(note.outerHTML).not.toMatch(/\[#[0-9A-Fa-f]{3,8}\]/);
    }
  });

  it("jumps to a section from the contents and marks it, without hiding the others", async () => {
    const user = userEvent.setup();
    render(<GuideContent role="president" contact={contact} />);
    const nav = screen.getByRole("navigation", { name: "안내 목차" });
    const admin = within(nav).getByRole("link", { name: "관리" });
    expect(admin).toHaveAttribute("href", "#guide-sec-admin");
    await user.click(admin);
    expect(admin).toHaveAttribute("aria-current", "location");
    expect(document.activeElement).toBe(document.getElementById("guide-sec-admin"));
    expect(window.location.hash).toBe("#guide-sec-admin");
    expect(heading("관리")).toBeInTheDocument();
    expect(heading("질문하기")).toBeInTheDocument();
    expect(screen.getByText(/통과번호:/)).toBeInTheDocument();
    expect(screen.queryByText(/시스템:/)).not.toBeInTheDocument();
  });

  it("searches across every topic, keeps matching lines, and clears", async () => {
    const user = userEvent.setup();
    render(<GuideContent role="owner" contact={contact} />);
    await user.type(screen.getByRole("searchbox", { name: "안내 검색" }), "메모리");
    // The contents follow the results: only the topics that still have a match.
    // 목차는 결과를 따른다: 맞는 것이 남은 주제만.
    expect(contents()).toEqual(["역할별 할 수 있는 일", "내 정보", "문의"]);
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

// One-column handbook (운하 brief, 2026-12-16): no cards, every section a full-width row
// under a 1px rule, the header a plain heading, the contents a sticky sidebar.
// 한 단 안내서 (운하 브리프, 2026-12-16): 카드 없이 섹션마다 1px 선 아래 전체 폭 줄,
// 머리는 그냥 제목, 목차는 고정 옆단.
describe("GuideContent handbook (2026-12-16)", () => {
  it("draws every section as a borderless full-width row under a hairline", () => {
    render(<GuideContent role="owner" contact={contact} />);
    const rows = [...document.querySelectorAll("[data-guide-row]")];
    expect(rows.map((row) => row.getAttribute("data-guide-row"))).toEqual([
      "ask",
      "pantry",
      "info",
      "files",
      "history",
      "hall",
      "activities",
      "account",
      "admin",
    ]);
    for (const row of rows) {
      expect(row).toHaveClass("border-t", "border-hairline");
      expect(row.className).not.toMatch(/rounded-2xl|col-span|shadow/);
    }
    expect(document.querySelector("[data-guide-grid]")).toBeNull();
  });

  it("uses a plain h1 with the role pill, no banner box", () => {
    render(<GuideContent role="owner" contact={contact} />);
    const header = document.querySelector("[data-guide-header]") as HTMLElement;
    expect(within(header).getByRole("heading", { level: 1, name: "이용 안내" })).toBeInTheDocument();
    expect(within(header).getByText("내 역할 · 운영자")).toBeInTheDocument();
    expect(header.className).not.toMatch(/bg-primary-soft|rounded/);
  });

  it("splits the role columns with 1px rules and marks mine with a top accent", () => {
    render(<GuideContent role="president" contact={contact} />);
    expect(document.querySelector("[data-guide-roles]")).toHaveClass("md:divide-x", "divide-hairline");
    const mine = document.querySelector("[data-mine]") as HTMLElement;
    expect(mine).toHaveTextContent(/^회장·운영자나/);
    expect(mine.className).toMatch(/inset_0_2px_0_var\(--primary\)/);
    expect(mine.className).not.toMatch(/rounded|border-transparent/);
  });

  it("links 활동 기록 to its own tab with the teal badge", () => {
    render(<GuideContent role="member" contact={contact} />);
    const row = document.querySelector('[data-guide-row="activities"]') as HTMLElement;
    expect(within(row).getByRole("link", { name: "활동 기록" })).toHaveAttribute("href", "/activities");
    expect(row.querySelector("[data-guide-badge]")).toHaveAttribute("data-page", "activities");
  });

  it("keeps the search box and the contents in one sticky sidebar", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const sidebar = document.querySelector("[data-guide-sidebar]") as HTMLElement;
    expect(sidebar).toHaveClass("sticky", "lg:top-8", "lg:self-start");
    expect(sidebar).toContainElement(screen.getByRole("searchbox", { name: "안내 검색" }));
    expect(sidebar).toContainElement(screen.getByRole("navigation", { name: "안내 목차" }));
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
    // Hover tints the row; nothing lifts.
    // hover 때 줄이 옅게 물들고, 들리지 않는다.
    expect(pantry?.className).toMatch(/hover:bg-canvas/);
    expect(pantry?.className).not.toMatch(/translate-y/);
    // 질문하기 is not a tile.
    // 질문하기는 타일이 아니다.
    expect(document.querySelector('[aria-labelledby="guide-ask"]')).not.toHaveAttribute("data-guide-tile");
  });

  it("offers the phone clips under the 질문하기 tips and in 찻장 (운하 2026-12-24)", () => {
    render(<GuideContent role="member" contact={contact} />);
    const ask = document.querySelector('[aria-labelledby="guide-ask"]') as HTMLElement;
    const tiles = within(ask).getAllByRole("button", { name: /초 영상$/ });
    expect(tiles.map((tile) => tile.getAttribute("data-guide-clip"))).toEqual(["ask-and-sources", "export-chat"]);
    expect(tiles[0]).toHaveAccessibleName("질문하고 근거 보기 14초 영상");
    // Tips first, then the clips, then the [1] playground.
    // 팁 다음에 영상, 그다음 [1] 놀이 패널.
    const clips = ask.querySelector("[data-guide-clips]") as HTMLElement;
    const playground = ask.querySelector("[data-guide-playground]") as HTMLElement;
    expect(clips.compareDocumentPosition(playground) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // In the linked 찻장 row the tile sits above the row's link overlay.
    // 링크가 걸린 찻장 줄에서는 타일이 줄 링크 덮개 위에 있다.
    const pantry = document.querySelector('[aria-labelledby="guide-pantry"]') as HTMLElement;
    expect(within(pantry).getByRole("button", { name: /찻장에서 차 찾기/ })).toHaveClass("relative", "z-10");
  });

  it("puts a bold sub-label above each 질문하기 tip, without list dots", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const tips = document.querySelector("[data-guide-tips]") as HTMLElement;
    const labels = [...tips.querySelectorAll("strong")].map((label) => label.textContent);
    expect(labels).toEqual(["구체적으로 질문하기", "근거 [1] 확인", "답이 없을 때", "파일 첨부", "파일로 받기", "지난 대화 관리"]);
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
});

// 새로 생긴 것 at the top of the guide (운하 brief, 2026-12-18).
// 이용 안내 맨 위의 새로 생긴 것 (운하 브리프, 2026-12-18).
describe("GuideContent 새로 생긴 것 (2026-12-18)", () => {
  it("opens with the newest three releases, the current version and a link to the history", () => {
    render(<GuideContent role="member" contact={contact} />);
    const block = document.querySelector("[data-guide-whats-new]") as HTMLElement;
    expect(within(block).getByRole("heading", { name: "새로 생긴 것" })).toBeInTheDocument();
    const rows = [...block.querySelectorAll("[data-whats-new-row]")];
    expect(rows).toHaveLength(3);
    const newestForMember = RELEASES.find((r) => r.items.some((item) => (item.audience ?? "all") === "all"));
    expect(rows[0]).toHaveAttribute("data-whats-new-row", newestForMember?.version);
    expect(within(block).getByText(/지금 버전/)).toHaveTextContent(`지금 버전 ${CURRENT_RELEASE.version}`);
    expect(within(block).getByRole("link", { name: "업데이트 기록 전체 보기" })).toHaveAttribute(
      "href",
      "/guide/updates",
    );
  });

  it("steps aside while searching", async () => {
    render(<GuideContent role="member" contact={contact} />);
    await userEvent.type(screen.getByRole("searchbox"), "별명");
    expect(document.querySelector("[data-guide-whats-new]")).toBeNull();
    expect(contents()).not.toContain("새로 생긴 것");
  });
});
