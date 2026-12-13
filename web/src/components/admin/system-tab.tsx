"use client";

import { useEffect, useState } from "react";
import { Clock, RefreshCw, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Health } from "@/lib/admin-pulse";
import { formatRelativeTime } from "@/lib/relative-time";
import { SERVICES, backupBadge, checkBadge, issueCount, type Tone } from "@/lib/system-view";
import { useBackupStatus } from "@/lib/use-admin-tabs";
import { cn } from "@/lib/utils";
import type { BackupRunOut, BackupStatusOut } from "@/types/admin";

// Absolute time in KST next to the relative one, whatever the viewer's clock zone.
// 보는 기기의 시간대와 상관없이 상대 시간 옆에 KST 절대 시간을 붙인다.
const KST = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// A dot before the word, green or crimson (운하 2026-12-13).
// 글자 앞에 점, 초록 또는 진홍 (운하 2026-12-13).
function Badge({ tone, children }: { tone: Tone; children: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-caption-bold whitespace-nowrap",
        tone === "ok" ? "bg-tea-green-soft text-tea-green" : "bg-semantic-error-soft text-semantic-error",
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

function StatusRow({
  label,
  run,
  tone,
  badge,
  detail,
}: {
  label: string;
  run: BackupRunOut | null;
  tone: Tone;
  badge: string;
  detail?: string | null;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-tone={tone}
      className={cn(
        "flex items-start justify-between gap-4 p-4",
        tone === "warn" && "bg-semantic-error-soft/35 ring-1 ring-semantic-error/20 ring-inset",
      )}
    >
      <div className="min-w-0 space-y-1">
        <p className="text-body font-medium text-ink">{label}</p>
        {run ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-taupe">
            <span>
              {formatRelativeTime(run.finished_at)} · {KST.format(new Date(run.finished_at))}
            </span>
            {/* The snapshot's name, as the server folder calls it.
                서버 폴더 이름 그대로의 스냅숏 이름. */}
            <code className="rounded bg-surface px-2 py-0.5 font-mono text-xs text-mocha">{run.backup_name}</code>
          </p>
        ) : (
          <p className="text-body-sm text-taupe">아직 기록이 없습니다.</p>
        )}
        {detail && <p className="break-words text-body-sm text-semantic-error">{detail}</p>}
      </div>
      <Badge tone={tone}>{badge}</Badge>
    </div>
  );
}

function BackupCard({ status }: { status: BackupStatusOut }) {
  const [backupTone, backupText] = backupBadge(status);
  const [checkTone, checkText] = checkBadge(status);
  const failure = status.last_failure;
  return (
    <div className="space-y-3">
      {failure && (
        <div
          role="alert"
          className="rounded-lg border border-semantic-error bg-semantic-error-soft p-4 text-body-sm text-semantic-error"
        >
          최근 백업 실패 · {formatRelativeTime(failure.finished_at)}
          {failure.note ? ` — ${failure.note}` : ""}
        </div>
      )}
      <div className="divide-y divide-hairline overflow-hidden rounded-xl border border-card-border bg-canvas">
        <StatusRow label="마지막 백업" run={status.last_backup} tone={backupTone} badge={backupText} />
        <StatusRow
          label="복구 점검"
          run={status.last_check}
          tone={checkTone}
          badge={checkText}
          detail={status.last_check && !status.last_check.ok ? status.last_check.note : null}
        />
      </div>
      <p className="flex items-start gap-1.5 text-caption text-taupe">
        <Clock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>
          매일 02:00 백업, 일요일 03:30 복구 점검. 백업이 {status.backup_stale_hours}시간, 점검이{" "}
          {status.check_stale_days}일 넘게 없거나 점검이 실패하면 빨간색으로 표시됩니다.
        </span>
      </p>
    </div>
  );
}

// The same /healthz the status strip reads, broken down per part (운하 2026-12-13).
// 현황 줄이 읽는 /healthz를 부분별로 (운하 2026-12-13).
function useHealth(reloadKey: number) {
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/healthz");
        const body = res.ok ? ((await res.json()) as Health) : null;
        if (!live) return;
        setHealth(body);
        setFailed(body === null);
      } catch {
        if (live) {
          setHealth(null);
          setFailed(true);
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [reloadKey]);
  return { health, failed };
}

function Services({ health, failed }: { health: Health | null; failed: boolean }) {
  return (
    <ul aria-label="서비스 상태" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {SERVICES.map(({ key, label }) => {
        const value = health?.[key];
        const ok = value === "ok";
        const text = failed ? "확인 불가" : value === undefined ? "…" : ok ? "정상" : "멈춤";
        return (
          <li
            key={key}
            data-service={key}
            className={cn(
              "flex items-center justify-between gap-3 rounded-xl border bg-canvas px-4 py-3",
              ok || value === undefined ? "border-card-border" : "border-semantic-error/30 bg-semantic-error-soft/35",
            )}
          >
            <span className="text-body-sm font-medium text-ink">{label}</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-caption-bold",
                ok ? "text-tea-green" : value === undefined && !failed ? "text-taupe" : "text-semantic-error",
              )}
            >
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function SystemTab() {
  const [reloadKey, setReloadKey] = useState(0);
  const { status, loading, error } = useBackupStatus(reloadKey);
  const { health, failed } = useHealth(reloadKey);
  const issues = issueCount(status, health) + (failed ? 1 : 0);
  const ready = status !== null || error !== null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-mocha">서버와 백업이 제대로 돌고 있는지 확인합니다.</p>
        <div className="flex items-center gap-2">
          {ready && !loading && (
            <span
              role="status"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption-bold",
                issues === 0 && !error
                  ? "bg-tea-green-soft text-tea-green"
                  : "bg-semantic-error-soft text-semantic-error",
              )}
            >
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {issues === 0 && !error ? "모두 정상" : `확인 필요 ${issues + (error ? 1 : 0)}건`}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => setReloadKey((n) => n + 1)}
            className="gap-1.5"
          >
            <RefreshCw aria-hidden className={cn("size-3.5", loading && "animate-spin")} />
            새로고침
          </Button>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-body font-semibold text-ink">서비스 상태</h2>
        <Services health={health} failed={failed} />
      </section>

      <section className="space-y-3">
        <h2 className="text-body font-semibold text-ink">백업 상태</h2>
        {loading && !status && <p className="text-body-sm text-taupe">불러오는 중…</p>}
        {error && <p className="text-body-sm text-semantic-error">{error}</p>}
        {status && <BackupCard status={status} />}
      </section>

      {/* A notice, not a form: these are edited on the server by hand (운하 2026-12-13).
          입력 칸이 아니라 안내: 서버에서 직접 고친다 (운하 2026-12-13). */}
      <aside className="flex items-start gap-3 rounded-xl border border-hairline bg-surface/70 px-4 py-3.5">
        <Terminal aria-hidden className="mt-0.5 size-4 shrink-0 text-mocha" />
        <div className="space-y-0.5">
          <p className="text-body-sm font-medium text-ink">페르소나·시스템 설정은 SSH로 관리합니다.</p>
          <p className="text-caption text-taupe">
            답변 말투(페르소나), 서버 설정, 연혁·명예의 전당 파일은 서버에서 직접 고칩니다.
          </p>
        </div>
      </aside>
    </div>
  );
}
