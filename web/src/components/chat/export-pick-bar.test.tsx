import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExportPickBar } from "./export-pick-bar";

afterEach(() => {
  cleanup();
});

function renderBar(overrides: Partial<Parameters<typeof ExportPickBar>[0]> = {}) {
  const props = {
    count: 0,
    total: 4,
    format: "md" as const,
    saving: false,
    onSelectAll: vi.fn(),
    onClear: vi.fn(),
    onCancel: vi.fn(),
    onSave: vi.fn(),
    ...overrides,
  };
  render(<ExportPickBar {...props} />);
  return props;
}

// 운하, 2027-01-01: 전체 선택 · 취소 · 저장 in the composer's place while picking.
// 운하 2027-01-01: 고르는 동안 입력창 자리에 전체 선택 · 취소 · 저장.
describe("ExportPickBar", () => {
  it("takes focus and asks to pick; 저장 waits for a pick", () => {
    renderBar();
    expect(screen.getByRole("region", { name: "내보낼 메시지 고르기" })).toHaveFocus();
    expect(screen.getByText("0개 선택됨")).toBeInTheDocument();
    expect(screen.getByText("담을 메시지를 눌러 고르세요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("says how many are picked and which file it saves", async () => {
    const user = userEvent.setup();
    const props = renderBar({ count: 2 });
    expect(screen.getByText("2개 선택됨")).toBeInTheDocument();
    expect(screen.getByText("Markdown 파일로 저장합니다.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(props.onSave).toHaveBeenCalledTimes(1);
  });

  it("offers 전체 선택 until everything is picked, then 전체 해제", async () => {
    const user = userEvent.setup();
    const props = renderBar({ count: 3 });
    await user.click(screen.getByRole("button", { name: "전체 선택" }));
    expect(props.onSelectAll).toHaveBeenCalledTimes(1);
    cleanup();
    const all = renderBar({ count: 4 });
    await user.click(screen.getByRole("button", { name: "전체 해제" }));
    expect(all.onClear).toHaveBeenCalledTimes(1);
  });

  it("cancels from 취소", async () => {
    const user = userEvent.setup();
    const props = renderBar({ count: 1 });
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it("locks the buttons while the file is being saved", () => {
    renderBar({ count: 2, saving: true });
    expect(screen.getByRole("button", { name: "저장 중…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "취소" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "전체 선택" })).toBeDisabled();
  });

  it("has nothing to select in a conversation with no exportable message", () => {
    renderBar({ total: 0 });
    expect(screen.getByRole("button", { name: "전체 선택" })).toBeDisabled();
  });
});
