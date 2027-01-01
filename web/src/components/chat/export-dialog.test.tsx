import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExportDialog } from "./export-dialog";

const SESSION = { id: "s1", title: "테스트 대화", lastMessageAt: null, messageCount: 4 };

afterEach(() => {
  cleanup();
});

// 운하, 2027-01-01: one pop-up chooses the range and the file format.
// 운하 2027-01-01: 팝업 하나에서 범위와 파일 형식을 고른다.
describe("ExportDialog", () => {
  it("stays closed without a conversation", () => {
    render(<ExportDialog session={null} onClose={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the conversation and starts on 대화 전체 with Word", () => {
    render(<ExportDialog session={SESSION} onClose={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "내보내기" })).toBeInTheDocument();
    expect(screen.getByText("테스트 대화")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /대화 전체/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /메시지 골라서/ })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Word" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Markdown" })).not.toBeChecked();
  });

  it("lists Word, PDF, Markdown in that order, and each one can be chosen", () => {
    render(<ExportDialog session={SESSION} onClose={vi.fn()} onConfirm={vi.fn()} />);
    const formats = screen.getAllByRole("radio").filter((radio) => radio.getAttribute("name") === "export-format");
    expect(formats.map((radio) => radio.getAttribute("value"))).toEqual(["docx", "pdf", "md"]);
    expect(screen.getByRole("radio", { name: "Word" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "Markdown" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "PDF" })).toBeEnabled();
    expect(screen.queryByText("준비 중")).not.toBeInTheDocument();
  });

  it("exports a PDF file when PDF is chosen", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ExportDialog session={SESSION} onClose={vi.fn()} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("radio", { name: "PDF" }));
    await user.click(screen.getByRole("button", { name: "내보내기" }));
    expect(onConfirm).toHaveBeenCalledWith(SESSION, "all", "pdf");
  });

  it("exports in the format that was chosen", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ExportDialog session={SESSION} onClose={vi.fn()} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("radio", { name: "Markdown" }));
    await user.click(screen.getByRole("button", { name: "내보내기" }));
    expect(onConfirm).toHaveBeenCalledWith(SESSION, "all", "md");
  });

  it("exports the whole conversation by default", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ExportDialog session={SESSION} onClose={vi.fn()} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "내보내기" }));
    expect(onConfirm).toHaveBeenCalledWith(SESSION, "all", "docx");
  });

  it("renames the button and confirms a pick when 메시지 골라서 is chosen", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ExportDialog session={SESSION} onClose={vi.fn()} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("radio", { name: /메시지 골라서/ }));
    expect(screen.queryByRole("button", { name: "내보내기" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "메시지 고르기" }));
    expect(onConfirm).toHaveBeenCalledWith(SESSION, "pick", "docx");
  });

  it("closes from 취소 without exporting", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(<ExportDialog session={SESSION} onClose={onClose} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("starts from the defaults again for the next conversation", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ExportDialog session={SESSION} onClose={vi.fn()} onConfirm={vi.fn()} />);
    await user.click(screen.getByRole("radio", { name: /메시지 골라서/ }));
    await user.click(screen.getByRole("radio", { name: "Markdown" }));
    rerender(<ExportDialog session={null} onClose={vi.fn()} onConfirm={vi.fn()} />);
    rerender(<ExportDialog session={{ ...SESSION, id: "s2" }} onClose={vi.fn()} onConfirm={vi.fn()} />);
    expect(await screen.findByRole("radio", { name: /대화 전체/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Word" })).toBeChecked();
  });
});
