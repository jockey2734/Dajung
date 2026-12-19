import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const downloadMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/export-sessions", () => ({ downloadSessionsMarkdown: downloadMock }));
vi.mock("@/components/shell/toast-provider", () => ({ flashToast: toastMock }));

const { ConversationExportSection } = await import(
  "@/components/me/conversation-export-section"
);

const SESSIONS = {
  sessions: [
    { id: "s1", title: "첫 대화", last_message_at: null, message_count: 2 },
    { id: "s2", title: "둘째 대화", last_message_at: "2026-12-19T00:00:00Z", message_count: 4 },
  ],
  remaining: null,
};

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  downloadMock.mockReset();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("ConversationExportSection", () => {
  it("starts with nothing selected, selects all, exports, and clears all", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(SESSIONS));
    const user = userEvent.setup();
    render(<ConversationExportSection />);

    const first = await screen.findByRole("checkbox", { name: "첫 대화" });
    const second = screen.getByRole("checkbox", { name: "둘째 대화" });
    expect(first).not.toBeChecked();
    expect(second).not.toBeChecked();
    expect(screen.getByText("0개 선택됨")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "선택한 대화 내보내기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "전체 해제" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "전체 선택" }));
    expect(first).toBeChecked();
    expect(second).toBeChecked();
    expect(screen.getByText("2개 선택됨")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "전체 선택" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "선택한 대화 내보내기" }));
    expect(downloadMock).toHaveBeenCalledWith(["s1", "s2"]);

    await user.click(screen.getByRole("button", { name: "전체 해제" }));
    expect(first).not.toBeChecked();
    expect(screen.getByText("0개 선택됨")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "선택한 대화 내보내기" })).toBeDisabled();
  });

  it("exports only the checked conversations", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(SESSIONS));
    const user = userEvent.setup();
    render(<ConversationExportSection />);

    await user.click(await screen.findByRole("checkbox", { name: "둘째 대화" }));
    expect(screen.getByText("1개 선택됨")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "선택한 대화 내보내기" }));
    expect(downloadMock).toHaveBeenCalledWith(["s2"]);
  });

  it("shows a toast when the download fails", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(SESSIONS));
    downloadMock.mockRejectedValueOnce(new Error("failed"));
    const user = userEvent.setup();
    render(<ConversationExportSection />);

    await user.click(await screen.findByRole("checkbox", { name: "첫 대화" }));
    await user.click(screen.getByRole("button", { name: "선택한 대화 내보내기" }));

    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.stringContaining("내보내지 못했습니다")));
  });

  it("shows empty and error states", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ sessions: [], remaining: null }));
    render(<ConversationExportSection />);
    expect(await screen.findByText("내보낼 대화가 없습니다.")).toBeInTheDocument();
    cleanup();

    fetchMock.mockRejectedValueOnce(new Error("network"));
    render(<ConversationExportSection />);
    expect(await screen.findByRole("alert")).toHaveTextContent("대화 목록을 불러오지 못했습니다.");
  });
});
