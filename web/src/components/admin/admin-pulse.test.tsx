import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AdminPulse } from "@/components/admin/admin-pulse";
import type { AdminUserOut } from "@/types/admin";

const fetchMock = vi.fn();
const users = [{ status: "active" }, { status: "active" }, { status: "suspended" }] as AdminUserOut[];
const recent = new Date(Date.now() - 60 * 60 * 1000).toISOString();

function answer(health: Record<string, string>) {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === "/api/admin/quota") return Response.json({ users: [{ used_today: 5 }, { used_today: 2 }] });
    if (url === "/api/healthz") return Response.json(health);
    return Response.json({ items: [{ rated_at: recent }], thumbs_down: 1, unresolved_down: 4 });
  });
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("AdminPulse (운하 2026-12-13)", () => {
  it("gives the operator four tiles, including 👎 of the last 7 days", async () => {
    answer({ status: "ok", db: "ok", qdrant: "ok", local_llm: "ok" });
    render(<AdminPulse users={users} owner />);
    expect(screen.getByText("2명")).toBeInTheDocument();
    expect(await screen.findByText("7회")).toBeInTheDocument();
    expect(screen.getByText("정상")).toBeInTheDocument();
    expect(screen.getByText("1건")).toBeInTheDocument();
    // Big tabular numbers in a hairline strip, not a box (운하 2026-12-15).
    // 상자 대신 얇은 선 띠에 큰 고정폭 숫자 (운하 2026-12-15).
    expect(screen.getByText("2명")).toHaveClass("tabular-nums", "text-[22px]");
    expect(screen.getByRole("region", { name: "운영 현황" })).not.toHaveClass("rounded-xl");
  });

  it("hands the 미처리 👎 count up for the 피드백 tab badge", async () => {
    answer({ status: "ok", db: "ok", qdrant: "ok", local_llm: "ok" });
    const seen: number[] = [];
    render(<AdminPulse users={users} owner onUnresolved={(n) => seen.push(n)} />);
    await screen.findByText("1건");
    expect(seen).toEqual([4]);
  });

  it("gives the president three tiles and never asks for feedback", async () => {
    answer({ status: "degraded", db: "ok", qdrant: "ok", local_llm: "down" });
    render(<AdminPulse users={users} owner={false} />);
    expect(await screen.findByText("점검 필요")).toBeInTheDocument();
    expect(screen.getByText("점검 필요").closest("[title]")).toHaveAttribute("title", "멈춤: 로컬 모델");
    expect(screen.queryByText("최근 7일")).toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(
      "/api/admin/feedback?rating=down&limit=50",
    );
  });
});
