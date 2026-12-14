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
    expect(topics()).toEqual(["전체 보기", "질문하기", "찻장·자료·정보", "연혁·명예의 전당", "내 정보"]);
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

// 운하 2026-12-15: themed icon badges, 바로 가기 only to pages the role can open,
// example pills that fill the chat unsent, and bold lead-ins.
// 운하 2026-12-15: 테마 색 아이콘 배지, 역할이 열 수 있는 페이지만 바로 가기,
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
    const hrefs = screen.getAllByRole("link", { name: "바로 가기" }).map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/pantry");
    expect(hrefs).toContain("/history");
    expect(hrefs).not.toContain("/files");
    expect(hrefs).not.toContain("/info");
    expect(hrefs).not.toContain("/admin");
  });

  it("gives staff the 자료·정보 links but not 관리", () => {
    render(<GuideContent role="staff" contact={contact} />);
    const hrefs = screen.getAllByRole("link", { name: "바로 가기" }).map((link) => link.getAttribute("href"));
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
