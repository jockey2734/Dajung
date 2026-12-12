import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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

function heading(name: string) {
  return screen.queryByRole("heading", { name });
}

describe("GuideContent sections by role (ADR-034)", () => {
  it("tells normal members they get curated tea/coffee/equipment answers, not the docs pages", () => {
    render(<GuideContent role="member" contact={contact} />);
    expect(screen.getAllByText(/차·커피·도구/).length).toBeGreaterThan(0);
    // Members now get cited answers (ADR-034 amendment), so the [1] hint applies to them too.
    // 일반 부원도 이제 인용 있는 답을 받는다 (ADR-034 개정) — [1] 안내도 해당된다.
    expect(screen.getByText(/\[1\]/)).toBeInTheDocument();
    expect(heading("찻장·자료·정보")).not.toBeInTheDocument();
    expect(heading("관리")).not.toBeInTheDocument();
    // Members attach pictures only (ADR-034, 2026-12-10) — no document attachments.
    // 일반 부원은 사진만 첨부한다 (ADR-034, 2026-12-10) — 문서 첨부는 없다.
    expect(screen.getByText(/사진 버튼으로/)).toBeInTheDocument();
    expect(screen.queryByText(/파일을 끌어다 놓거나/)).not.toBeInTheDocument();
    // Members view the 찻장 and may be given editing (ADR-034, 2026-12-10).
    // 일반 부원은 찻장을 보고, 편집을 허락받을 수 있다 (ADR-034, 2026-12-10).
    expect(heading("찻장")).toBeInTheDocument();
    expect(screen.getByText(/찻장 편집.*허락하면/)).toBeInTheDocument();
    // 연혁 is staff-only (운하 2026-12-12). 연혁은 집행부만 본다.
    expect(heading("연혁")).not.toBeInTheDocument();
  });

  it("shows 집행부 the documents, pantry and term rules but not admin work", () => {
    render(<GuideContent role="staff" contact={contact} />);
    expect(heading("찻장·자료·정보")).toBeInTheDocument();
    expect(screen.getByText(/정보: 회비·쓰는 플랫폼·집행부 결정/)).toBeInTheDocument();
    expect(screen.getByText(/\[1\]/)).toBeInTheDocument();
    expect(screen.getByText(/임기가 끝나면 일반 부원/)).toBeInTheDocument();
    expect(screen.getByText(/파일을 업로드하시겠습니까\?.*지울 수 없으니/)).toBeInTheDocument();
    expect(heading("관리")).not.toBeInTheDocument();
  });

  it("adds admin work for the president, and the system tab for the owner only", () => {
    render(<GuideContent role="president" contact={contact} />);
    expect(heading("관리")).toBeInTheDocument();
    expect(screen.getByText(/통과번호/)).toBeInTheDocument();
    expect(screen.getByText(/질문 한도:/)).toBeInTheDocument();
    expect(screen.queryByText(/시스템:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/대화: 모든 사람의 대화/)).not.toBeInTheDocument();
    expect(screen.queryByText(/임기가 끝나면 일반 부원/)).not.toBeInTheDocument();
    cleanup();

    render(<GuideContent role="owner" contact={contact} />);
    expect(screen.getByText(/시스템:/)).toBeInTheDocument();
    expect(screen.getByText(/대화: 모든 사람의 대화/)).toBeInTheDocument();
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
