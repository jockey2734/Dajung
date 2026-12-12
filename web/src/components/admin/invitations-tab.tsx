"use client";

import { useState } from "react";
import { Copy, Users } from "lucide-react";
import { Popover } from "radix-ui";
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
import { useInvitations } from "@/lib/use-admin-tabs";
import { displayName } from "@/lib/display-name";
import { goneCount, isActive, signupText } from "@/lib/invitations-view";
import { cn } from "@/lib/utils";
import type { InvitationOut, InvitationRole } from "@/types/admin";

const ACTION_ERROR_FALLBACK = "요청을 처리하지 못했습니다.";
const DEFAULT_DAYS = 7;

// Mirrors api/app/invitations.py DAY_RANGE (운하 2026-12-08, ADR-034).
// api/app/invitations.py DAY_RANGE와 같다 (운하 2026-12-08, ADR-034).
const MAX_DAYS: Record<InvitationRole, number> = { staff: 14, member: 30 };
const ROLE_NAMES: Record<InvitationRole, string> = { staff: "집행부", member: "일반 부원" };

function RoleBadge({ role }: { role: InvitationRole }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full px-2 text-caption-bold whitespace-nowrap",
        role === "staff" ? "bg-primary-soft text-ink" : "border border-hairline bg-surface text-taupe",
      )}
    >
      {ROLE_NAMES[role]}
    </span>
  );
}

function StatusBadge({ status }: { status: InvitationOut["status"] }) {
  const style =
    status === "활성"
      ? "bg-tea-green-soft text-tea-green"
      : "bg-surface text-taupe border border-hairline";
  return (
    <span className={`inline-flex h-5 items-center rounded-full px-2 text-caption-bold whitespace-nowrap ${style}`}>
      {status}
    </span>
  );
}

export function InvitationsTab() {
  const { invitations, loading, issue, revoke } = useInvitations();
  const [issueOpen, setIssueOpen] = useState(false);
  const [role, setRole] = useState<InvitationRole>("staff");
  const [note, setNote] = useState("");
  const [days, setDays] = useState(String(DEFAULT_DAYS));
  // Same one-time rule as the S20 temporary password: the plaintext code
  // lives only while this dialog stays open (S15/S19 never return it again).
  // S20 임시 비밀번호와 동일한 1회 규칙: 평문 코드는 이 다이얼로그가 열려
  // 있는 동안만 존재한다 (S15/S19는 다시 반환하지 않는다).
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<InvitationOut | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Used and expired codes stay out of the way by default (운하 2026-12-13).
  // 사용됨·만료 통과번호는 기본으로 숨긴다 (운하 2026-12-13).
  const [hideOld, setHideOld] = useState(true);

  function resetIssueDialog(nextOpen: boolean) {
    setIssueOpen(nextOpen);
    setIssuedCode(null);
    setCopied(false);
    setActionError(null);
    if (nextOpen) {
      setRole("staff");
      setNote("");
      setDays(String(DEFAULT_DAYS));
    }
  }

  async function handleIssue() {
    setBusy(true);
    setActionError(null);
    try {
      const wanted = Math.floor(Number(days)) || DEFAULT_DAYS;
      const created = await issue(role, note, Math.min(MAX_DAYS[role], Math.max(1, wanted)));
      setIssuedCode(created.code);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!issuedCode) return;
    await navigator.clipboard.writeText(issuedCode);
    setCopied(true);
  }

  if (loading && invitations.length === 0) {
    return <div className="p-8 text-center text-taupe">로딩 중...</div>;
  }

  const oldCount = invitations.filter((row) => !isActive(row)).length;
  const shown = hideOld ? invitations.filter(isActive) : invitations;

  function revokeButton(row: InvitationOut) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="h-7 rounded-full border-semantic-error/30 px-3 text-caption text-semantic-error hover:bg-semantic-error-soft hover:text-semantic-error"
        onClick={() => {
          setActionError(null);
          setRevokeTarget(row);
        }}
      >
        폐기
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-body-sm text-mocha">신입 부원과 집행부 가입용 통과번호를 발급하고 관리합니다.</p>
          {/* Codes are stored as a hash only (SECURITY.md §3), so they show once.
              통과번호는 해시로만 저장되어 (SECURITY.md §3) 한 번만 보인다. */}
          <p className="text-caption text-taupe">
            통과번호는 발급할 때 한 번만 보입니다. 잃어버리면 폐기하고 새로 발급하세요.
          </p>
        </div>
        <Button onClick={() => resetIssueDialog(true)}>통과번호 발급</Button>
      </div>

      {oldCount > 0 && (
        <label className="flex w-fit cursor-pointer items-center gap-2 text-body-sm text-mocha">
          <input
            type="checkbox"
            checked={hideOld}
            onChange={(event) => setHideOld(event.target.checked)}
            className="size-4 accent-primary"
          />
          사용됨·만료 숨기기
          {hideOld && <span className="text-caption text-taupe">지난 통과번호 {oldCount}개 숨김</span>}
        </label>
      )}

      {invitations.length === 0 ? (
        <p className="rounded-xl border border-hairline bg-canvas p-8 text-center text-body text-taupe">
          발급된 통과번호가 없습니다.
        </p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-hairline bg-canvas p-8 text-center text-body text-taupe">
          지금 쓸 수 있는 통과번호가 없습니다.
        </p>
      ) : (
        <>
          {/* Phones: a card per code (2026-12-13).
              휴대폰: 통과번호마다 카드 (2026-12-13). */}
          <ul data-invite-cards className="flex flex-col overflow-hidden rounded-xl border border-card-border bg-canvas md:hidden">
            {shown.map((row) => (
              <li
                key={row.id}
                className={cn(
                  "flex items-start gap-3 border-b border-hairline-soft px-4 py-3 last:border-b-0",
                  !isActive(row) && "opacity-65",
                )}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={row.status} />
                    <RoleBadge role={row.role} />
                    <span className="min-w-0 break-words text-body-sm text-ink">{row.note ?? "-"}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-taupe">
                    <span className="tabular-nums">만료 {row.expires_at.slice(0, 10)}</span>
                    <Signups row={row} />
                  </div>
                </div>
                {isActive(row) && revokeButton(row)}
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-xl border border-card-border bg-canvas md:block">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-hairline bg-surface text-caption-bold whitespace-nowrap text-taupe">
                  <th className="px-4 py-2.5">상태</th>
                  <th className="px-4 py-2.5">역할</th>
                  <th className="px-4 py-2.5">메모</th>
                  <th className="px-4 py-2.5">만료</th>
                  <th className="px-4 py-2.5">가입</th>
                  <th className="w-20 px-4 py-2.5">
                    <span className="sr-only">액션</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr
                    key={row.id}
                    className={cn(
                      "border-b border-hairline-soft transition-colors last:border-b-0 hover:bg-surface/60",
                      !isActive(row) && "opacity-65",
                    )}
                  >
                    <td className="px-4 py-2.5">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="px-4 py-2.5">
                      <RoleBadge role={row.role} />
                    </td>
                    <td className="px-4 py-2.5 text-ink">{row.note ?? "-"}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-taupe tabular-nums">
                      {row.expires_at.slice(0, 10)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <Signups row={row} />
                    </td>
                    <td className="px-4 py-2.5 text-right">{isActive(row) && revokeButton(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Dialog open={issueOpen} onOpenChange={resetIssueDialog}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>통과번호 발급</DialogTitle>
            <DialogDescription>
              가입에 필요한 통과번호를 발급합니다. 만료 전까지 여러 명이 같은 통과번호로 가입할 수
              있습니다.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            {issuedCode ? (
              <>
                <div className="flex items-center gap-2 rounded-lg border border-card-border bg-surface p-3">
                  <code className="flex-1 break-all font-mono text-body">{issuedCode}</code>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="통과번호 복사"
                    onClick={copyCode}
                  >
                    <Copy className="size-4" />
                  </Button>
                </div>
                {copied && <p className="text-caption text-semantic-success">복사되었습니다.</p>}
                <p className="text-body-sm text-semantic-error">
                  이 통과번호는 지금 한 번만 표시됩니다. 카톡·문자로만 전달하고 다른 곳에 기록하지
                  마세요. 만료 전까지 누구나 쓸 수 있으니 받을 사람에게만 보내 주세요.
                </p>
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="invite-role">역할</Label>
                  <select
                    id="invite-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as InvitationRole)}
                    className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
                  >
                    <option value="staff">집행부 (최대 14일)</option>
                    <option value="member">일반 부원 (최대 30일)</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="invite-note">메모 (수신자, 선택)</Label>
                  <Input
                    id="invite-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={1000}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="invite-days">유효 기간 (일)</Label>
                  <Input
                    id="invite-days"
                    type="number"
                    min={1}
                    max={MAX_DAYS[role]}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                </div>
              </>
            )}
            {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => resetIssueDialog(false)}>
              닫기
            </Button>
            {!issuedCode && (
              <Button disabled={busy} onClick={handleIssue}>
                발급
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revokeTarget} onOpenChange={(o) => !o && setRevokeTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>통과번호 폐기</DialogTitle>
            <DialogDescription>
              폐기하면 즉시 만료되어 가입에 사용할 수 없습니다. 기록은 삭제되지 않습니다.
            </DialogDescription>
          </DialogHeader>
          {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevokeTarget(null)}>
              취소
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setActionError(null);
                try {
                  await revoke(revokeTarget!.id);
                  setRevokeTarget(null);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
                } finally {
                  setBusy(false);
                }
              }}
            >
              폐기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// "2명 가입", and when names came with it, a click shows who (운하 2026-12-13).
// "2명 가입". 이름이 함께 오면 누르면 누가 가입했는지 보인다 (운하 2026-12-13).
function Signups({ row }: { row: InvitationOut }) {
  const text = signupText(row);
  const names = row.signup_names;
  if (!names || (names.length === 0 && goneCount(row) === 0)) {
    return <span className="text-taupe tabular-nums">{text}</span>;
  }
  const gone = goneCount(row);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={`${text}, 가입한 계정 보기`}
          className="inline-flex items-center gap-1 rounded-md px-1 text-mocha tabular-nums underline-offset-4 hover:bg-surface hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Users aria-hidden className="size-3.5" />
          {text}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 max-h-64 min-w-44 overflow-y-auto rounded-lg border border-hairline bg-canvas p-2 text-body-sm shadow-lg"
        >
          <p className="px-1 pb-1 text-caption-bold text-taupe">이 통과번호로 가입</p>
          <ul aria-label="가입한 계정" className="flex flex-col">
            {names.map((account, index) => (
              <li key={`${account.name}-${index}`} className="px-1 py-0.5 text-ink">
                {displayName(account, "admin")}
              </li>
            ))}
          </ul>
          {gone > 0 && <p className="px-1 pt-1 text-caption text-taupe">삭제된 계정 {gone}명</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
