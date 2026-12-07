import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { BackupRunOut, BackupStatusOut } from "@/types/admin";

const routerMock = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { SystemTab } = await import("@/components/admin/system-tab");

const HOUR = 60 * 60 * 1000;

function run(
  kind: BackupRunOut["kind"],
  hoursAgo: number,
  extra: Partial<BackupRunOut> = {},
) {
  return {
    kind,
    ok: true,
    backup_name: "2026-12-08_0200",
    note: null,
    finished_at: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
    ...extra,
  } satisfies BackupRunOut;
}

const FRESH: BackupStatusOut = {
  last_backup: run("backup", 6),
  last_failure: null,
  last_check: run("restore_check", 72),
  backup_stale: false,
  check_stale: false,
  backup_stale_hours: 48,
  check_stale_days: 8,
};

const fetchMock = vi.fn();

function serve(body: BackupStatusOut | null, status = 200) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    if (String(input) !== "/api/admin/system/backups")
      throw new Error(`unexpected ${input}`);
    return body === null
      ? Response.json(
          { error: { code: "boom", message: "서버 오류" } },
          { status },
        )
      : Response.json(body);
  });
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("SystemTab backup status", () => {
  it("shows a fresh backup and a passed check as healthy", async () => {
    serve(FRESH);
    render(<SystemTab />);

    const backup = await screen.findByRole("group", { name: "마지막 백업" });
    expect(within(backup).getByText("정상")).toBeInTheDocument();
    expect(within(backup).getByText(/6시간 전/)).toBeInTheDocument();
    const check = screen.getByRole("group", { name: "복구 점검" });
    expect(within(check).getByText("통과")).toBeInTheDocument();
    expect(within(check).getByText(/3일 전/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("flags a stale backup and a missing check", async () => {
    serve({
      ...FRESH,
      last_backup: run("backup", 50),
      backup_stale: true,
      last_check: null,
      check_stale: true,
    });
    render(<SystemTab />);

    const backup = await screen.findByRole("group", { name: "마지막 백업" });
    expect(within(backup).getByText("확인 필요")).toBeInTheDocument();
    const check = screen.getByRole("group", { name: "복구 점검" });
    expect(within(check).getByText("기록 없음")).toBeInTheDocument();
  });

  it("shows a failed check with its reason", async () => {
    serve({
      ...FRESH,
      last_check: run("restore_check", 2, {
        ok: false,
        note: "RESTORE CHECK found mismatches",
      }),
      check_stale: true,
    });
    render(<SystemTab />);

    const check = await screen.findByRole("group", { name: "복구 점검" });
    expect(within(check).getByText("실패")).toBeInTheDocument();
    expect(
      within(check).getByText(/RESTORE CHECK found mismatches/),
    ).toBeInTheDocument();
  });

  it("warns about a backup failure newer than the last good backup", async () => {
    serve({
      ...FRESH,
      last_failure: run("backup", 1, { ok: false, note: "only 3GB free" }),
    });
    render(<SystemTab />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("최근 백업 실패");
    expect(alert).toHaveTextContent("only 3GB free");
  });

  it("shows an error message when the status cannot be loaded", async () => {
    serve(null, 500);
    render(<SystemTab />);

    expect(
      await screen.findByText("백업 상태를 불러오지 못했습니다."),
    ).toBeInTheDocument();
  });
});
