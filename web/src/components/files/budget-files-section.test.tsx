import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";

import { useBudgetFiles } from "@/lib/use-budget-files";
import type { BudgetFile } from "@/types/files";

import { BudgetFilesSection } from "./budget-files-section";

const RECEIPT: BudgetFile = {
  id: "b-1",
  name: "테스트 영수증.pdf",
  category: "재정/영수증-증빙",
  semester: "2025-1",
  size: 34_816,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// 예산·회계 파일 for 기획부 and 총무부 (운하 2027-01-01).
// 기획부·총무부용 예산·회계 파일 (운하 2027-01-01).
describe("BudgetFilesSection", () => {
  it("starts folded and lists each file as its own download link", () => {
    const { container } = render(<BudgetFilesSection files={[RECEIPT]} />);
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    const link = container.querySelector("a")!;
    expect(link).toHaveAttribute("href", "/api/budget-files/b-1/download");
    expect(link).toHaveAttribute("download");
    expect(screen.getByText("2025년 1학기 · 영수증-증빙 · PDF · 34KB")).toBeInTheDocument();
  });
});

describe("useBudgetFiles", () => {
  it("loads the list, and stays empty when refused or turned off", async () => {
    const fetchMock = vi.fn(async () => Response.json({ files: [RECEIPT] }));
    vi.stubGlobal("fetch", fetchMock);
    const loaded = renderHook(() => useBudgetFiles(true));
    await waitFor(() => expect(loaded.result.current).toEqual([RECEIPT]));

    fetchMock.mockImplementation(async () => Response.json({ error: {} }, { status: 403 }));
    const refused = renderHook(() => useBudgetFiles(true));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(refused.result.current).toEqual([]);

    renderHook(() => useBudgetFiles(false));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
