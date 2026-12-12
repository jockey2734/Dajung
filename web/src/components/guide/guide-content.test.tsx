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
