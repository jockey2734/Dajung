import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { PrivacyConsentModal } = await import("@/components/shell/privacy-consent-modal");

afterEach(cleanup);

describe("PrivacyConsentModal", () => {
  it("states what is kept, where it goes, who reads it, how long, and how to delete", () => {
    render(<PrivacyConsentModal version="2026-12-09" />);
    for (const title of ["모으는 것", "쓰는 곳", "처리하는 곳", "보는 사람", "보관 기간", "삭제 요청"]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    // The paid fallback sends data abroad; the notice must say so (SECURITY.md §11).
    // 유료 대체는 국외로 보낸다. 고지문에 있어야 한다 (SECURITY.md §11).
    expect(screen.getByText(/Anthropic\(미국\)/)).toBeInTheDocument();
    expect(screen.getByText(/기한 없이 보관/)).toBeInTheDocument();
  });

  it("starts only after the box is ticked", async () => {
    const user = userEvent.setup();
    render(<PrivacyConsentModal version="2026-12-09" />);
    const start = screen.getByRole("button", { name: "동의 후 시작" });
    expect(start).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    expect(start).toBeEnabled();
  });
});
