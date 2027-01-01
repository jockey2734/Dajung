import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const signOut = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ signOut: (...args: unknown[]) => signOut(...args) }));

const { PrivacyConsentModal } = await import("@/components/shell/privacy-consent-modal");

afterEach(() => {
  cleanup();
  signOut.mockClear();
});

describe("PrivacyConsentModal", () => {
  it("shows the four key points without opening the details", () => {
    render(<PrivacyConsentModal version="2026-12-15" />);
    const summary = screen.getByRole("list");
    for (const title of ["수집 및 이용", "처리하는 곳", "보관 기간", "열람 및 삭제"]) {
      expect(within(summary).getByText(title)).toBeInTheDocument();
    }
    // Retention and the US transfer must be visible up front, not only behind the toggle.
    // 보관 기간과 미국 전송은 토글 뒤가 아니라 처음부터 보여야 한다.
    expect(within(summary).getByText(/기한 없이 보관/)).toBeInTheDocument();
    expect(within(summary).getByText(/Anthropic\(미국\).*질문과 관련 자료 일부가 전송/)).toBeInTheDocument();
    expect(within(summary).getByText(/답변 평가, 사용 기록/)).toBeInTheDocument();
    // Web search words going to NAVER must be up front too (운하 2027-01-02).
    // 웹 검색의 검색어가 네이버로 간다는 것도 처음부터 보여야 한다 (운하 2027-01-02).
    expect(within(summary).getByText(/웹 검색을 쓰면 검색어가 네이버 검색으로 전송됩니다\./)).toBeInTheDocument();
    // Who reads the download record must be up front too (ADR-042, 2026-12-25).
    // 내려받기 기록을 누가 보는지도 처음부터 보여야 한다 (ADR-042, 2026-12-25).
    expect(within(summary).getByText(/누가·무엇을·언제 받았는지 남고, 이 기록은 운영자와 회장이 봅니다/)).toBeInTheDocument();
    // Minutes: what is collected, who reads it, and that deleting keeps it (ADR-048).
    // 회의록: 모으는 것, 보는 사람, 지워도 남는 것 (ADR-048).
    expect(within(summary).getByText(/회의 메모와 회의록, 출석한 사람의 이름도 모읍니다/)).toBeInTheDocument();
    expect(within(summary).getByText(/그 학기 명단에 계정이 연결된 집행부만 봅니다/)).toBeInTheDocument();
    expect(within(summary).getByText(/화면에서 지워도 동아리 서버에 남습니다/)).toBeInTheDocument();
  });

  it("keeps the full six items behind an expandable toggle", async () => {
    const user = userEvent.setup();
    render(<PrivacyConsentModal version="2026-12-15" />);
    const toggle = screen.getByRole("button", { name: "세부 처리 기준 자세히 보기" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("privacy-details")).toHaveAttribute("inert");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("privacy-details")).not.toHaveAttribute("inert");
    const details = document.getElementById("privacy-details")!;
    for (const title of ["모으는 것", "쓰는 곳", "처리하는 곳", "보는 사람", "보관 기간", "삭제 요청"]) {
      expect(within(details).getByText(title)).toBeInTheDocument();
    }
    expect(within(details).getByText(/이 기록은 운영자와 회장이 봅니다/)).toBeInTheDocument();
    expect(within(details).getByText(/검색어가 네이버 검색으로 전송됩니다/)).toBeInTheDocument();
  });

  it("starts only after the box is ticked, and the whole row ticks it", async () => {
    const user = userEvent.setup();
    render(<PrivacyConsentModal version="2026-12-15" />);
    const start = screen.getByRole("button", { name: "동의하고 시작하기" });
    expect(start).toBeDisabled();
    await user.click(screen.getByText("위 개인정보 처리 안내를 확인했으며 동의합니다."));
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(start).toBeEnabled();
  });

  it("says cancelling logs out, and does so", async () => {
    const user = userEvent.setup();
    render(<PrivacyConsentModal version="2026-12-15" />);
    expect(screen.getByText(/동의하지 않으면 다정 AI를 쓸 수 없으며/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "취소하고 로그아웃" }));
    expect(signOut).toHaveBeenCalledWith({ redirectTo: "/login" });
  });

  it("cannot be dismissed with Esc", async () => {
    const user = userEvent.setup();
    render(<PrivacyConsentModal version="2026-12-15" />);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
  });
});
