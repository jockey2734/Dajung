import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
// PageSwitcher (rendered inside TopBar) reads the pathname for its active pill.
// TopBar 안에 렌더되는 PageSwitcher가 활성 표시용으로 pathname을 읽는다.
vi.mock("next/navigation", () => ({
  usePathname: () => "/chat",
  useRouter: () => ({ push: vi.fn() }),
}));

const { TopBar } = await import("@/components/shell/top-bar");

afterEach(() => {
  cleanup();
});

describe("TopBar admin entry (webapp-spec S20)", () => {
  it("shows the admin shield for owner and president", () => {
    render(<TopBar userName="운하" role="owner" />);
    expect(screen.getByRole("link", { name: "관리자 페이지" })).toHaveAttribute("href", "/admin");
    cleanup();

    render(<TopBar userName="회장" role="president" />);
    expect(screen.getByRole("link", { name: "관리자 페이지" })).toBeInTheDocument();
  });

  it("hides the admin shield for staff and when me is unavailable", () => {
    render(<TopBar userName="운영진" role="staff" />);
    expect(screen.queryByRole("link", { name: "관리자 페이지" })).not.toBeInTheDocument();
    cleanup();

    render(<TopBar userName="누군가" role={null} />);
    expect(screen.queryByRole("link", { name: "관리자 페이지" })).not.toBeInTheDocument();
  });
});

describe("TopBar user menu (plan I-2)", () => {
  it("links to the personal page", async () => {
    const user = userEvent.setup();
    render(<TopBar userName="차덕후" role="staff" />);
    await user.click(screen.getByRole("button", { name: "차덕후" }));
    expect(await screen.findByRole("menuitem", { name: "내 정보" })).toHaveAttribute("href", "/me");
  });
});

describe("TopBar pages for normal members (ADR-034)", () => {
  it("shows 찻장 and 자료 to 집행부", () => {
    render(<TopBar userName="집행부" role="staff" />);
    expect(screen.getByRole("link", { name: "찻장" })).toHaveAttribute("href", "/pantry");
    expect(screen.getByRole("link", { name: "자료" })).toHaveAttribute("href", "/files");
  });

  it("gives normal members 채팅 and 찻장 only (ADR-034, 2026-12-10)", () => {
    render(<TopBar userName="부원" role="member" />);
    expect(screen.getByRole("link", { name: "찻장" })).toHaveAttribute("href", "/pantry");
    expect(screen.queryByRole("link", { name: "자료" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "관리자 페이지" })).not.toBeInTheDocument();
  });
});

describe("TopBar guide entry", () => {
  it.each(["owner", "president", "staff", "member", null] as const)(
    "links every account (%s) to the guide",
    (role) => {
      render(<TopBar userName="누구" role={role} />);
      expect(screen.getByRole("link", { name: "이용 안내" })).toHaveAttribute("href", "/guide");
    },
  );
});

describe("TopBar current-info pill (ADR-035)", () => {
  it("shows 정보 to 집행부 and hides it from normal members", () => {
    render(<TopBar userName="집행부" role="staff" />);
    expect(screen.getByRole("link", { name: "정보" })).toHaveAttribute("href", "/info");
    cleanup();

    render(<TopBar userName="부원" role="member" />);
    expect(screen.queryByRole("link", { name: "정보" })).not.toBeInTheDocument();
  });
});

describe("PageSwitcher page colours", () => {
  it("gives each page pill its own theme, so hover previews that page's colour", () => {
    render(<TopBar userName="집행부" role="staff" />);
    expect(screen.getByRole("link", { name: "채팅" })).toHaveAttribute("data-page", "chat");
    expect(screen.getByRole("link", { name: "찻장" })).toHaveAttribute("data-page", "pantry");
    expect(screen.getByRole("link", { name: "자료" })).toHaveAttribute("data-page", "files");
    expect(screen.getByRole("link", { name: "정보" })).toHaveAttribute("data-page", "info");
    expect(screen.getByRole("link", { name: "찻장" }).className).toContain("hover:bg-primary-soft");
  });
});

describe("TopBar on phones (2026-12-09 mobile layout)", () => {
  it("hides the page row and the name below sm, keeping the mascot link", () => {
    render(<TopBar userName="집행부" role="staff" />);
    expect(screen.getByRole("link", { name: "찻장" }).parentElement).toHaveClass("hidden", "sm:flex");
    expect(screen.getByText("다정 AI")).toHaveClass("hidden", "xl:inline");
    // The clock pushed the buttons off a phone screen (운하 2027-01-02).
    // 시각은 휴대폰 화면에서 버튼을 밖으로 밀어냈다 (운하 2027-01-02).
    expect(screen.getByTitle("지금 시각")).toHaveClass("hidden", "md:flex");
    // The time is left of the temperature, in one box (운하 2027-01-02).
    // 시각은 기온 왼쪽, 한 칸 안에 있다 (운하 2027-01-02).
    expect(document.querySelector("[data-status-box]")?.firstElementChild).toBe(screen.getByTitle("지금 시각"));
    expect(screen.getByRole("link", { name: /다정 마스코트/ })).toHaveAttribute("href", "/chat");
  });

  // Dark mode is live (운하 brief, 2026-12-16): every account gets the sun/moon switch.
  // 다크 모드 공개 (운하 브리프, 2026-12-16): 모든 계정에 해·달 스위치가 있다.
  it("gives every account the light/dark switch", () => {
    render(<TopBar userName="테스트" role="member" />);
    expect(screen.getByRole("button", { name: /화면/ })).toBeInTheDocument();
  });
});
