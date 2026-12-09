"use client";

import { useBackupStatus } from "@/lib/use-admin-tabs";
import { formatRelativeTime } from "@/lib/relative-time";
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

type Tone = "ok" | "warn";

function Badge({ tone, children }: { tone: Tone; children: string }) {
  const style =
    tone === "ok"
      ? "bg-tea-green-soft text-tea-green"
      : "bg-semantic-error-soft text-semantic-error";
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-caption-bold ${style}`}
    >
      {children}
    </span>
  );
}

function when(run: BackupRunOut): string {
  return `${formatRelativeTime(run.finished_at)} · ${KST.format(new Date(run.finished_at))} · ${run.backup_name}`;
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
      className="flex items-start justify-between gap-4 p-4"
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-body font-medium text-ink">{label}</p>
        <p className="text-body-sm text-taupe">
          {run ? when(run) : "아직 기록이 없습니다."}
        </p>
        {detail && (
          <p className="break-words text-body-sm text-semantic-error">
            {detail}
          </p>
        )}
      </div>
      <Badge tone={tone}>{badge}</Badge>
    </div>
  );
}

function backupBadge(s: BackupStatusOut): [Tone, string] {
  if (s.last_backup === null) return ["warn", "기록 없음"];
  return s.backup_stale ? ["warn", "확인 필요"] : ["ok", "정상"];
}

function checkBadge(s: BackupStatusOut): [Tone, string] {
  if (s.last_check === null) return ["warn", "기록 없음"];
  if (!s.last_check.ok) return ["warn", "실패"];
  return s.check_stale ? ["warn", "확인 필요"] : ["ok", "통과"];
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
      <div className="divide-y divide-hairline rounded-lg border border-card-border bg-canvas">
        <StatusRow
          label="마지막 백업"
          run={status.last_backup}
          tone={backupTone}
          badge={backupText}
        />
        <StatusRow
          label="복구 점검"
          run={status.last_check}
          tone={checkTone}
          badge={checkText}
          detail={
            status.last_check && !status.last_check.ok
              ? status.last_check.note
              : null
          }
        />
      </div>
      <p className="text-body-sm text-taupe">
        매일 02:00 백업, 일요일 03:30 복구 점검. 백업이{" "}
        {status.backup_stale_hours}시간, 점검이 {status.check_stale_days}일 넘게
        없거나 점검이 실패하면 빨간색으로 표시됩니다.
      </p>
    </div>
  );
}

export function SystemTab() {
  const { status, loading, error } = useBackupStatus();
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-body font-semibold text-ink">백업 상태</h2>
        {loading && <p className="text-body-sm text-taupe">불러오는 중…</p>}
        {error && <p className="text-body-sm text-semantic-error">{error}</p>}
        {status && <BackupCard status={status} />}
      </section>
      <p className="rounded-lg border border-card-border bg-canvas p-6 text-body text-taupe">
        페르소나·시스템 설정은 SSH로 관리합니다.
      </p>
    </div>
  );
}
