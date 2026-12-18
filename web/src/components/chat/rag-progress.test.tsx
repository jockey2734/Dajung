import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { RagProgress } from "./rag-progress";
import { WaitCards } from "./wait-cards";
import type { WaitCard } from "@/lib/wait-cards";

const emptyPantry = { items: [], coffee_alert: { alert: true, total_estimated_g: 0, threshold_g: 500 } };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(emptyPantry), { headers: { "content-type": "application/json" } })),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("RagProgress", () => {
  it("announces only the status label, not the ticking timer", () => {
    render(<RagProgress label="자료를 검색하고 있어요" stage="retrieving" />);
    expect(screen.getByRole("status")).toHaveTextContent(/^자료를 검색하고 있어요$/);
  });

  it("marks finished steps and the current one", () => {
    render(<RagProgress label="자료를 검색하고 있어요" stage="retrieving" />);
    const steps = screen.getByRole("list", { name: "진행 단계" });
    expect(steps).toHaveTextContent("분류");
    expect(steps).not.toHaveTextContent("✓");
    // The finished step carries a drawn check icon (운하 2026-12-18).
    // 끝난 단계에는 그린 체크 아이콘이 붙는다 (운하 2026-12-18).
    expect(screen.getByText("분류").querySelector("svg")).not.toBeNull();
    expect(screen.getByText("검색").querySelector("svg")).toBeNull();
    expect(screen.getByText("검색")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("정리")).not.toHaveAttribute("aria-current");
  });

  it("hides the steps for mode turns, which skip routing", () => {
    render(<RagProgress label="웹에서 검색하고 있어요" stage={null} />);
    expect(screen.queryByRole("list", { name: "진행 단계" })).not.toBeInTheDocument();
  });

  it("counts the seconds spent waiting", () => {
    render(<RagProgress label="질문을 분류하고 있어요" stage="routing" />);
    expect(screen.queryByText("0초")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText("1초")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(64_000));
    expect(screen.getByText("1분 5초")).toBeInTheDocument();
  });

  // After a refresh the answer has already been running; count from when it started.
  // 새로고침 뒤에는 답이 이미 돌고 있었다. 시작한 때부터 센다.
  it("counts from startedAt when the answer began before this page", () => {
    vi.setSystemTime(new Date("2026-12-05T06:01:15Z"));
    render(<RagProgress label="자료를 검색하고 있어요" stage="retrieving" startedAt="2026-12-05T06:00:00.000Z" />);
    expect(screen.getByText("1분 15초")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText("1분 16초")).toBeInTheDocument();
  });
});

describe("WaitCards", () => {
  const deck: WaitCard[] = [
    { kind: "tea", text: "첫 번째 카드" },
    { kind: "tip", text: "두 번째 카드" },
  ];

  it("stays hidden for a quick answer, then shows a card and rotates through the deck", async () => {
    render(<WaitCards deck={deck} />);
    expect(screen.queryByText("첫 번째 카드")).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText("첫 번째 카드")).toBeInTheDocument();
    expect(screen.getByText("차 이야기")).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(8000));
    expect(screen.getByText("두 번째 카드")).toBeInTheDocument();
    expect(screen.getByText("사용 팁")).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(8000));
    expect(screen.getByText("첫 번째 카드")).toBeInTheDocument();
  });

  it("leads with a pantry warning when weighed coffee is low", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              items: [
                {
                  id: "c1",
                  name: "예시 원두",
                  kind: "coffee",
                  remaining_pct: 25,
                  capacity_g: 1000,
                  estimated_g: 250,
                  note: null,
                  updated_by: { id: "u1", name: "운영진" },
                  created_at: "2026-12-01T00:00:00Z",
                  updated_at: "2026-12-01T00:00:00Z",
                },
              ],
              coffee_alert: { alert: true, total_estimated_g: 250, threshold_g: 500 },
            }),
            { headers: { "content-type": "application/json" } },
          ),
      ),
    );
    render(<WaitCards deck={deck} />);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText("찻장 알림")).toBeInTheDocument();
    expect(screen.getByText("커피가 약 250g 남았어요 (기준 500g). 채울 때가 됐어요.")).toBeInTheDocument();
  });

  it("keeps showing facts when the pantry request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    render(<WaitCards deck={deck} />);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByText("첫 번째 카드")).toBeInTheDocument();
  });
});
