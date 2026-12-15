import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MyMemory } from "@/lib/server-me";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

const { MemorySection } = await import("@/components/me/memory-section");

const memory: MyMemory = {
  content: "- 인수인계 문서를 자주 확인함",
  updated_at: "2026-12-01T00:00:00Z",
  enabled: true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MemorySection (plan I-3)", () => {
  it("shows the memory rendered, its length and the switch", async () => {
    const user = userEvent.setup();
    render(<MemorySection initial={memory} />);
    // Opens as a rendered preview (운하 2026-12-13); 편집 shows the box.
    // 그려진 미리보기로 연다 (운하 2026-12-13). 편집을 누르면 칸이 나온다.
    const shown = screen.getByRole("region", { name: "메모리 미리보기" });
    expect(within(shown).getByRole("listitem")).toHaveTextContent("인수인계 문서를 자주 확인함");
    expect(screen.getByText("답변에 반영 중")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "편집" }));
    expect(screen.getByLabelText("메모리 내용")).toHaveValue("- 인수인계 문서를 자주 확인함");
    expect(screen.getByText("17 / 1000")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "답변에 메모리 사용" })).toBeChecked();
    // Owner decision 2026-12-06: off keeps the weekly update, answers skip it.
    // 운하 결정 2026-12-06: 꺼도 주간 갱신은 계속되고 답변에만 쓰지 않는다.
    expect(screen.getByText(/꺼도 매주 갱신은 계속됩니다/)).toBeInTheDocument();
  });

  it("switches memory off for answers", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(Response.json({ memory_enabled: false }));
    vi.stubGlobal("fetch", fetchSpy);
    const user = userEvent.setup();
    render(<MemorySection initial={memory} />);

    await user.click(screen.getByRole("switch", { name: "답변에 메모리 사용" }));

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/me",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ memory_enabled: false }) }),
    );
    expect(await screen.findByText("답변에 메모리를 쓰지 않습니다.")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "답변에 메모리 사용" })).not.toBeChecked();
    expect(screen.getByText("일시 중지됨")).toBeInTheDocument();
    // The layout re-reads /auth/me so the chat footer follows.
    // 레이아웃이 /auth/me를 다시 읽어 채팅 아래 표시가 따라온다.
    expect(refresh).toHaveBeenCalled();
  });

  it("puts the switch back when saving it fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 500 })));
    const user = userEvent.setup();
    render(<MemorySection initial={memory} />);

    await user.click(screen.getByRole("switch", { name: "답변에 메모리 사용" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("설정을 바꾸지 못했습니다.");
    expect(screen.getByRole("switch", { name: "답변에 메모리 사용" })).toBeChecked();
  });

  it("saves an edited memory", async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(
        Response.json({ content: "- 새 메모", updated_at: "2026-12-07T00:00:00Z", enabled: true }),
      );
    vi.stubGlobal("fetch", fetchSpy);
    const user = userEvent.setup();
    render(<MemorySection initial={memory} />);

    expect(screen.getByRole("button", { name: "메모리 저장" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "편집" }));
    const box = screen.getByLabelText("메모리 내용");
    await user.clear(box);
    await user.type(box, "- 새 메모");
    await user.click(screen.getByRole("button", { name: "메모리 저장" }));

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/me/memory",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ content: "- 새 메모" }) }),
    );
    expect(await screen.findByText("메모리를 저장했습니다.")).toBeInTheDocument();
  });

  it("asks before clearing, and clears only when confirmed", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchSpy);
    const user = userEvent.setup();
    render(<MemorySection initial={memory} />);

    await user.click(screen.getByRole("button", { name: "비우기" }));
    expect(screen.getByText(/이전 내용까지 모두 지워집니다/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "비우기" }));
    await user.click(screen.getByRole("button", { name: "메모리 비우기" }));

    expect(fetchSpy).toHaveBeenCalledWith("/api/me/memory", { method: "DELETE" });
    expect(await screen.findByText("메모리를 비웠습니다.")).toBeInTheDocument();
    expect(screen.getByLabelText("메모리 내용")).toHaveValue("");
  });

  it("explains an empty memory", () => {
    render(<MemorySection initial={{ content: "", updated_at: null, enabled: true }} />);
    expect(screen.getByLabelText("메모리 내용")).toHaveAttribute(
      "placeholder",
      expect.stringContaining("매주 대화를 바탕으로"),
    );
    expect(screen.getByRole("button", { name: "비우기" })).toBeDisabled();
  });

  it("warns in amber from 90% with what the weekly update really does", async () => {
    const user = userEvent.setup();
    render(<MemorySection initial={{ ...memory, content: "가".repeat(899) }} />);
    expect(document.querySelector("[data-memory-warning]")).toBeNull();
    await user.click(screen.getByRole("button", { name: "편집" }));
    await user.type(screen.getByLabelText("메모리 내용"), "나");
    expect(screen.getByText("900 / 1000")).toHaveClass("text-amber-ink");
    expect(document.querySelector("[data-memory-warning]")).toHaveTextContent(
      "매주 갱신 때 다정 AI가 다시 줄여 정리하며, 1000자를 넘는 끝부분은 잘립니다.",
    );
  });
  // One sheet with the header row (운하 improve.md, 2026-12-15).
  // 머리 줄이 있는 시트 한 장 (운하 improve.md, 2026-12-15).
  it("puts the title, status pill and switch in the header, with the real last update", () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000 - 60_000).toISOString();
    render(<MemorySection initial={{ ...memory, updated_at: twoDaysAgo }} />);
    expect(screen.getByRole("heading", { name: "메모리" })).toBeInTheDocument();
    const pill = document.querySelector("[data-memory-state]");
    expect(pill).toHaveTextContent("답변에 반영 중 · 마지막 갱신 2일 전");
    expect(screen.getByRole("switch", { name: "답변에 메모리 사용" })).toBeInTheDocument();
  });

  it("hides the last update when there is none, and says paused when off", () => {
    render(<MemorySection initial={{ content: "", updated_at: null, enabled: false }} />);
    const pill = document.querySelector("[data-memory-state]");
    expect(pill).toHaveTextContent("일시 중지됨");
    expect(pill).not.toHaveTextContent("마지막 갱신");
    expect(document.querySelector("[data-memory-updated]")).toBeNull();
  });

  it("shows the near-limit notice as an amber callout above the count and buttons", () => {
    render(<MemorySection initial={{ ...memory, content: "가".repeat(1000) }} />);
    const warning = document.querySelector("[data-memory-warning]");
    expect(warning).toHaveAttribute("role", "note");
    expect(warning).toHaveClass("bg-amber-soft", "text-amber-ink");
    expect(screen.getByText("1000 / 1000")).toHaveClass("text-amber-ink");
    expect(screen.getByRole("button", { name: "비우기" })).toBeEnabled();
  });
});
