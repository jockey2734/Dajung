"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AdminApiError } from "@/lib/admin-escalate";
import { displayName } from "@/lib/display-name";
import { formatRelativeTime } from "@/lib/relative-time";
import { RoleBadge } from "@/components/admin/account-bits";
import { limitLabel, roleDefaults, usageLevel, usageText } from "@/lib/quota-view";
import { cn } from "@/lib/utils";
import { useQuota } from "@/lib/use-admin-tabs";
import type { QuotaUserOut, QuotaUserPatch } from "@/types/admin";

const FALLBACK = "요청을 처리하지 못했습니다.";

type Choice = "role" | "unlimited" | "custom";

const CHOICES: [Choice, string][] = [
  ["role", "역할 기본"],
  ["unlimited", "무제한"],
  ["custom", "직접 정하기"],
];

function choiceOf(user: QuotaUserOut): Choice {
  if (user.unlimited) return "unlimited";
  return user.daily_limit_override === null ? "role" : "custom";
}

// Whole numbers 1–999 only, matching the API's bounds.
// API 범위와 같은 1–999 정수만.
function parseLimit(text: string): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= 1 ? value : null;
}


// Question limits (owner decision 2026-12-08): see today's count per account,
// reset one or everyone, give an account no limit or its own number, and turn
// limits off for the whole club. The owner row has no actions.
// 질문 한도 (운하 결정 2026-12-08): 계정별 오늘 횟수 보기, 계정 하나·전원 초기화,
// 계정 무제한·개인 숫자, 동아리 전체 한도 끄기. owner 행에는 버튼이 없다.
export function QuotaTab() {
  const {
    overview,
    loading,
    error,
    refresh,
    setLimitsEnabled,
    resetAll,
    resetUser,
    setUserLimit,
  } = useQuota();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [target, setTarget] = useState<QuotaUserOut | null>(null);
  const [choice, setChoice] = useState<Choice>("role");
  const [customText, setCustomText] = useState("");

  async function run(action: () => Promise<unknown>, done?: () => void) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      done?.();
    } catch (err) {
      setActionError(err instanceof AdminApiError ? err.message : FALLBACK);
    } finally {
      setBusy(false);
    }
  }

  function openLimit(user: QuotaUserOut) {
    setActionError(null);
    setChoice(choiceOf(user));
    setCustomText(user.daily_limit_override === null ? "" : String(user.daily_limit_override));
    setTarget(user);
  }

  if (!overview) {
    return (
      <p className={`text-body-sm ${error ? "text-semantic-error" : "text-taupe"}`}>
        {error ?? (loading ? "불러오는 중…" : FALLBACK)}
      </p>
    );
  }

  const enabled = overview.limits_enabled;
  const defaults = roleDefaults(overview);

  // 초기화 only when there is something to give back (운하 2026-12-13).
  // 되돌려 줄 것이 있을 때만 초기화 (운하 2026-12-13).
  const rowActions = (user: QuotaUserOut) => (
    <div className="flex gap-1.5">
      <Button
        variant="ghost"
        size="sm"
        disabled={busy || user.used_today === 0}
        onClick={() => void run(() => resetUser(user.user_id))}
        className="h-7 px-2.5 text-caption"
      >
        초기화
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => openLimit(user)}
        className="h-7 px-2.5 text-caption"
      >
        한도 설정
      </Button>
    </div>
  );
  const customLimit = parseLimit(customText);
  const patch: QuotaUserPatch | null =
    choice === "unlimited"
      ? { unlimited: true, daily_limit: null }
      : choice === "role"
        ? { unlimited: false, daily_limit: null }
        : customLimit === null
          ? null
          : { unlimited: false, daily_limit: customLimit };

  return (
    <div className="flex flex-col gap-3">
      <section className="flex flex-col gap-3 rounded-xl border border-card-border bg-canvas p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* One switch for the whole club, with a status pill (운하 2026-12-13).
              동아리 전체 스위치 하나와 상태 알약 (운하 2026-12-13). */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="전체 한도"
              disabled={busy}
              onClick={() => void run(() => setLimitsEnabled(!enabled))}
              className={cn(
                "relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60",
                enabled ? "bg-tea-green" : "bg-hairline-strong",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "absolute top-0.5 size-5 rounded-full bg-canvas shadow-sm transition-all",
                  enabled ? "left-[1.375rem]" : "left-0.5",
                )}
              />
            </button>
            <span className="text-body font-semibold text-ink">전체 한도</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-caption-bold",
                enabled ? "bg-tea-green-soft text-tea-green" : "bg-surface text-taupe",
              )}
            >
              <span aria-hidden className={cn("size-1.5 rounded-full", enabled ? "bg-tea-green" : "bg-hairline-strong")} />
              {enabled ? "한도 적용 중" : "한도 꺼짐"}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setActionError(null);
                setConfirmAll(true);
              }}
            >
              모두 초기화
            </Button>
            <Button variant="ghost" size="sm" disabled={loading} onClick={() => void refresh()}>
              <RefreshCw className="size-4" />
              새로고침
            </Button>
          </div>
        </div>
        <p className="text-body-sm text-taupe">
          {enabled ? "계정마다 하루 질문 한도가 적용됩니다." : "지금은 아무도 하루 한도가 없습니다."}{" "}
          하루 질문 수는 매일 자정(한국 시간)에 다시 채워지고, 실패한 답은 세지 않습니다.
          {overview.reset_all_at &&
            ` 마지막 전체 초기화: ${formatRelativeTime(overview.reset_all_at)}.`}
        </p>
        {defaults.length > 0 && (
          // Role defaults, read-only from server config (운하 2026-12-13).
          // 역할별 기본 한도, 서버 설정에서 읽기 전용으로 (운하 2026-12-13).
          <div className="flex flex-wrap items-center gap-2 border-t border-hairline-soft pt-3">
            <span className="text-caption-bold text-mocha">역할별 기본 한도</span>
            {defaults.map((item) => (
              <span
                key={item.label}
                className="inline-flex h-6 items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 text-caption text-mocha"
              >
                {item.label}
                <span className="font-semibold text-ink tabular-nums">{item.value}</span>
              </span>
            ))}
            <span className="text-caption text-taupe">· 서버 설정에서 바꿉니다</span>
          </div>
        )}
      </section>

      {error && <p className="text-body-sm text-semantic-error">{error}</p>}
      {actionError && !confirmAll && target === null && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {actionError}
        </p>
      )}

      {/* Phones: a card per account (2026-12-13).
          휴대폰: 계정마다 카드 (2026-12-13). */}
      <ul data-quota-cards className="flex flex-col overflow-hidden rounded-xl border border-card-border bg-canvas md:hidden">
        {overview.users.map((user) => (
          <li key={user.user_id} className="flex flex-col gap-2 border-b border-hairline-soft px-4 py-3 last:border-b-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink">{displayName(user, "admin")}</span>
              <RoleBadge role={user.role} />
              {user.status !== "active" && <span className="text-caption text-semantic-error">중지</span>}
            </div>
            <Usage user={user} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <LimitTag user={user} />
              {user.role !== "owner" && rowActions(user)}
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto rounded-xl border border-card-border bg-canvas md:block">
        <table className="w-full border-collapse text-left text-body-sm">
          <thead>
            <tr className="border-b border-hairline bg-surface text-caption-bold whitespace-nowrap text-taupe">
              <th className="px-4 py-2.5">이름</th>
              <th className="px-4 py-2.5">역할</th>
              <th className="px-4 py-2.5">오늘 사용</th>
              <th className="px-4 py-2.5">한도</th>
              <th className="px-4 py-2.5">
                <span className="sr-only">액션</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {overview.users.map((user) => (
              <tr key={user.user_id} className="border-b border-hairline-soft transition-colors last:border-b-0 hover:bg-surface/60">
                <td className="px-4 py-2.5 font-medium text-ink">
                  {displayName(user, "admin")}
                  {user.status !== "active" && (
                    <span className="ml-1 text-caption text-semantic-error">중지</span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <RoleBadge role={user.role} />
                </td>
                <td className="px-4 py-2.5">
                  <Usage user={user} />
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  <LimitTag user={user} />
                </td>
                <td className="py-2 pr-3 pl-2 whitespace-nowrap">
                  {user.role === "owner" ? (
                    <span className="sr-only">없음</span>
                  ) : (
                    <div className="flex justify-end">{rowActions(user)}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={confirmAll} onOpenChange={(o) => !o && setConfirmAll(false)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>모두 초기화</DialogTitle>
            <DialogDescription>
              모든 계정의 오늘 질문 수를 0으로 되돌립니다. 내일부터는 평소대로 셉니다.
            </DialogDescription>
          </DialogHeader>
          {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmAll(false)}>
              취소
            </Button>
            <Button disabled={busy} onClick={() => void run(resetAll, () => setConfirmAll(false))}>
              초기화
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>한도 설정 — {target ? displayName(target, "admin") : ""}</DialogTitle>
            <DialogDescription>
              저장하면 바로 적용됩니다.
              {!enabled && " 지금은 전체 한도가 꺼져 있어, 다시 켤 때부터 적용됩니다."}
            </DialogDescription>
          </DialogHeader>
          <fieldset className="flex flex-col gap-2 py-2">
            <legend className="sr-only">하루 한도</legend>
            {CHOICES.map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 text-body-sm text-ink">
                <input
                  type="radio"
                  name="quota-choice"
                  value={value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                  className="accent-primary"
                />
                {label}
              </label>
            ))}
            <div className="flex flex-col gap-1.5 pl-6">
              <Label htmlFor="quota-limit">하루 질문 수</Label>
              <Input
                id="quota-limit"
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                className="w-28"
                disabled={choice !== "custom"}
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
              />
              {choice === "custom" && customText !== "" && customLimit === null && (
                <p className="text-caption text-semantic-error">1~999 사이 숫자를 입력해 주세요.</p>
              )}
            </div>
          </fieldset>
          {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              취소
            </Button>
            <Button
              disabled={busy || patch === null}
              onClick={() =>
                void run(
                  () => setUserLimit(target!.user_id, patch!),
                  () => setTarget(null),
                )
              }
            >
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// "3 / 5" with a slim bar when capped: amber from 80%, red when used up.
// 한도가 있으면 "3 / 5"와 얇은 막대: 80%부터 주황, 다 쓰면 빨강.
function Usage({ user }: { user: QuotaUserOut }) {
  const level = usageLevel(user.used_today, user.limit);
  const share = user.limit ? Math.min(100, (user.used_today / user.limit) * 100) : 0;
  return (
    <div className="flex min-w-32 flex-col gap-1">
      <span className="flex items-center gap-2 whitespace-nowrap text-ink tabular-nums">
        {usageText(user)}
        {user.remaining === 0 && (
          <span className="rounded-full bg-semantic-error-soft px-2 py-0.5 text-caption-bold text-semantic-error">
            한도 도달
          </span>
        )}
      </span>
      {level !== "none" && (
        <span
          role="meter"
          aria-label="오늘 사용"
          aria-valuemin={0}
          aria-valuemax={user.limit ?? 0}
          aria-valuenow={user.used_today}
          data-level={level}
          className="block h-1.5 w-28 overflow-hidden rounded-full bg-hairline-soft"
        >
          <span
            className={cn(
              "block h-full rounded-full transition-all",
              level === "full" ? "bg-semantic-error" : level === "warn" ? "bg-[#D97706]" : "bg-primary/70",
            )}
            style={{ width: `${share}%` }}
          />
        </span>
      )}
    </div>
  );
}

function LimitTag({ user }: { user: QuotaUserOut }) {
  const label = limitLabel(user);
  if (user.source === "custom") {
    return (
      <span className="inline-flex h-6 items-center rounded-full border border-[#E8C48A] bg-[#FBF1DF] px-2.5 text-caption-bold text-[#9A5B13]">
        {label}
      </span>
    );
  }
  return <span className="text-taupe">{label}</span>;
}
