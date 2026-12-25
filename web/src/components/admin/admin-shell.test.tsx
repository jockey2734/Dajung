import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// The shell only: data hooks and every tab body are stubs.
// 셸만 본다: 데이터 훅과 탭 내용은 모두 가짜다.
vi.mock("@/lib/use-admin", () => ({
  useAdmin: () => ({
    users: [],
    president: null,
    transfers: [],
    loading: false,
    error: null,
    transferPresident: vi.fn(),
    updateUser: vi.fn(),
    changeRole: vi.fn(),
    resetPassword: vi.fn(),
  }),
}));
vi.mock("@/components/admin/admin-pulse", () => ({ AdminPulse: () => null }));
vi.mock("@/components/admin/transfer-tab", () => ({ TransferTab: () => <p>이양 탭</p> }));
vi.mock("@/components/admin/shared-files-tab", () => ({ SharedFilesTab: () => <p>공유 파일 탭 내용</p> }));
vi.mock("@/components/admin/downloads-tab", () => ({ DownloadsTab: () => <p>기록 탭 내용</p> }));

const { AdminShell } = await import("@/components/admin/admin-shell");

afterEach(cleanup);

describe("AdminShell tabs (ADR-042, 운하 2026-12-25)", () => {
  it("gives the 회장 the 공유 파일 and 내려받기 기록 tabs, but not the owner-only ones", async () => {
    const user = userEvent.setup();
    render(<AdminShell viewerId="u-1" viewerRole="president" />);
    expect(screen.getByRole("tab", { name: "공유 파일" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "내려받기 기록" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "대화" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "시스템" })).toBeNull();
    await user.click(screen.getByRole("tab", { name: "공유 파일" }));
    expect(screen.getByText("공유 파일 탭 내용")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "내려받기 기록" }));
    expect(screen.getByText("기록 탭 내용")).toBeInTheDocument();
  });

  it("puts both tabs right after 문서 for the owner too", () => {
    render(<AdminShell viewerId="u-1" viewerRole="owner" />);
    const names = screen.getAllByRole("tab").map((tab) => tab.textContent);
    const docs = names.indexOf("문서");
    expect(names.slice(docs, docs + 3)).toEqual(["문서", "공유 파일", "내려받기 기록"]);
    expect(names).toContain("시스템");
  });
});
