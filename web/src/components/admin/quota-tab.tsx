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
import { ROLE_LABELS } from "@/lib/roles";
import { useQuota } from "@/lib/use-admin-tabs";
import type { QuotaSource, QuotaUserOut, QuotaUserPatch } from "@/types/admin";

const FALLBACK = "요청을 처리하지 못했습니다.";

const SOURCE_LABELS: Record<QuotaSource, string> = {
  role: "역할 기본",
  custom: "개인 설정",
  unlimited: "무제한",
  global_off: "전체 해제",
};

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

function usage(user: QuotaUserOut): string {
  return user.limit === null ? String(user.used_today) : `${user.used_today} / ${user.limit}`;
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
      <section className="space-y-3 rounded-lg border border-card-border bg-canvas p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-body font-medium text-ink">전체 한도: {enabled ? "켜짐" : "꺼짐"}</p>
            <p className="text-body-sm text-taupe">
              {enabled
                ? "계정마다 하루 질문 한도가 적용됩니다."
                : "지금은 아무도 하루 한도가 없습니다."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => setLimitsEnabled(!enabled))}
            >
              {enabled ? "전체 한도 끄기" : "전체 한도 켜기"}
            </Button>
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
          하루 질문 수는 매일 자정(한국 시간)에 다시 채워지고, 실패한 답은 세지 않습니다.
          {overview.reset_all_at &&
            ` 마지막 전체 초기화: ${formatRelativeTime(overview.reset_all_at)}.`}
        </p>
      </section>

      {error && <p className="text-body-sm text-semantic-error">{error}</p>}
      {actionError && !confirmAll && target === null && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {actionError}
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-card-border bg-canvas">
        <table className="w-full border-collapse text-left text-body-sm">
          <thead>
            <tr className="border-b border-hairline bg-surface text-caption-bold text-taupe">
              <th className="px-4 py-2.5">이름</th>
              <th className="px-4 py-2.5">역할</th>
              <th className="px-4 py-2.5">오늘 사용</th>
              <th className="px-4 py-2.5">한도</th>
              <th className="px-4 py-2.5">액션</th>
            </tr>
          </thead>
          <tbody>
            {overview.users.map((user) => (
              <tr key={user.user_id} className="border-b border-hairline last:border-b-0">
                <td className="px-4 py-2.5 font-medium text-ink">
                  {displayName(user, "admin")}
                  {user.status !== "active" && (
                    <span className="ml-1 text-caption text-semantic-error">중지</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-taupe">
                  {ROLE_LABELS[user.role]}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-ink">
                  <span>{usage(user)}</span>
                  {user.remaining === 0 && (
                    <span className="ml-2 rounded-full bg-semantic-error-soft px-2 py-0.5 text-caption-bold text-semantic-error">
                      한도 도달
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-taupe">
                  {SOURCE_LABELS[user.source]}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  {user.role === "owner" ? (
                    <span className="text-taupe">-</span>
                  ) : (
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy || user.used_today === 0}
                        onClick={() => void run(() => resetUser(user.user_id))}
                      >
                        초기화
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => openLimit(user)}
                      >
                        한도 설정
                      </Button>
                    </div>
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
