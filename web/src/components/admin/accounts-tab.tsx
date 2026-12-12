"use client";

import { useState } from "react";
import { Copy, Search } from "lucide-react";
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
import {
  ACCOUNT_TERM_MONTHS,
  addMonthsClamped,
  dateInputToExpiresAt,
  toDateInputValue,
} from "@/lib/account-term";
import { displayName } from "@/lib/display-name";
import { formatRelativeTime } from "@/lib/relative-time";
import {
  AccountMenu,
  PantryBadge,
  RoleBadge,
  StaffTerm,
  StatusDot,
  type AccountMenuActions,
} from "@/components/admin/account-bits";
import { accountCounts, filterAccounts, type AccountFilter } from "@/lib/accounts-view";
import { cn } from "@/lib/utils";
import type { AdminUserOut, AdminUserPatch, Role } from "@/types/admin";

const ACTION_ERROR_FALLBACK = "요청을 처리하지 못했습니다.";

export function AccountsTab({
  viewerId,
  viewerRole,
  users,
  onUpdate,
  onResetPassword,
  onChangeRole,
}: {
  viewerId: string;
  viewerRole: Role;
  users: AdminUserOut[];
  onUpdate: (userId: string, patch: AdminUserPatch) => Promise<AdminUserOut>;
  onResetPassword: (userId: string) => Promise<{ temporary_password: string }>;
  // ADR-034: POST /admin/users/{id}/role — only 집행부 ↔ 일반 부원.
  // ADR-034: POST /admin/users/{id}/role — 집행부 ↔ 일반 부원만.
  onChangeRole: (
    userId: string,
    role: "staff" | "member",
    expiresAt?: string,
  ) => Promise<AdminUserOut>;
}) {
  const [termTarget, setTermTarget] = useState<AdminUserOut | null>(null);
  const [termDate, setTermDate] = useState("");
  const [suspendTarget, setSuspendTarget] = useState<AdminUserOut | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<AdminUserOut | null>(null);
  const [promoteDate, setPromoteDate] = useState("");
  const [demoteTarget, setDemoteTarget] = useState<AdminUserOut | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUserOut | null>(null);
  const [editTarget, setEditTarget] = useState<AdminUserOut | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editName, setEditName] = useState("");
  // Held only while the reset dialog is open — closing it discards the
  // plaintext for good (S19 returns it exactly once; there is no re-read).
  // 재설정 다이얼로그가 열려 있는 동안만 유지 — 닫으면 평문은 영구히 사라진다
  // (S19가 딱 한 번만 반환하며 다시 조회할 방법이 없다).
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Row-level 찻장 편집 toggle has no dialog, so its error shows under the table.
  // 행의 찻장 편집 토글은 다이얼로그가 없어 오류를 표 아래에 보인다.
  const [pantryError, setPantryError] = useState<string | null>(null);
  const [pantryBusyId, setPantryBusyId] = useState<string | null>(null);
  // Search and group pills above the table (운하 2026-12-13).
  // 표 위 검색과 묶음 알약 (운하 2026-12-13).
  const [filter, setFilter] = useState<AccountFilter>("all");
  const [query, setQuery] = useState("");

  // Members only (ADR-034, 2026-12-10): lets one member edit the 찻장.
  // 일반 부원 전용 (ADR-034, 2026-12-10): 그 부원이 찻장을 편집하게 한다.
  async function togglePantry(user: AdminUserOut) {
    setPantryBusyId(user.id);
    setPantryError(null);
    try {
      await onUpdate(user.id, { can_edit_pantry: !user.can_edit_pantry });
    } catch (err) {
      setPantryError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
    } finally {
      setPantryBusyId(null);
    }
  }

  // Spec (S20): owner rows show disabled actions to a president viewer.
  // Self-suspend is 422 on the backend — disable it here too.
  // 명세 (S20): president에게 owner 행 액션은 비활성. 자기 자신 suspend는
  // 백엔드 422 — 여기서도 비활성.
  function rowActionsDisabled(user: AdminUserOut): boolean {
    return user.role === "owner" && viewerRole !== "owner";
  }

  function openTerm(user: AdminUserOut) {
    setActionError(null);
    setTermTarget(user);
    setTermDate(user.expires_at ? user.expires_at.slice(0, 10) : toDateInputValue(new Date()));
  }

  // The API refuses a date that is not ahead; the picker stops it first.
  // API는 지나간 날짜를 거절한다. 날짜 선택기가 먼저 막는다.
  const today = toDateInputValue(new Date());

  function openPromote(user: AdminUserOut) {
    setActionError(null);
    setPromoteTarget(user);
    setPromoteDate(toDateInputValue(addMonthsClamped(new Date(), ACCOUNT_TERM_MONTHS)));
  }

  function openEdit(user: AdminUserOut) {
    setActionError(null);
    setEditTarget(user);
    setEditTitle(user.title ?? "");
    setEditName(user.name);
  }

  // 직책 is display-only and changes every semester; 실명 is owner-only (owner
  // decision 2026-12-06, API 403 otherwise) and sent only when it changed.
  // 직책은 표시용이고 학기마다 바뀐다. 실명은 owner만 (운하 결정 2026-12-06, 그 밖은
  // API 403) 고칠 수 있고 바뀐 경우에만 보낸다.
  function editPatch(user: AdminUserOut): AdminUserPatch {
    const patch: AdminUserPatch = { title: editTitle.trim() || null };
    const name = editName.trim();
    if (viewerRole === "owner" && name && name !== user.name) patch.name = name;
    return patch;
  }

  async function runAction(action: () => Promise<unknown>, close: () => void) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      close();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
    } finally {
      setBusy(false);
    }
  }

  async function copyTempPassword() {
    if (!tempPassword) return;
    await navigator.clipboard.writeText(tempPassword);
    setCopied(true);
  }

  function actionsFor(user: AdminUserOut, withEdit: boolean): AccountMenuActions {
    return {
      edit: withEdit ? () => openEdit(user) : undefined,
      term: user.role === "staff" ? () => openTerm(user) : undefined,
      promote: user.role === "member" ? () => openPromote(user) : undefined,
      pantry:
        user.role === "member"
          ? { on: user.can_edit_pantry, busy: pantryBusyId === user.id, toggle: () => void togglePantry(user) }
          : undefined,
      demote:
        user.role === "staff"
          ? () => {
              setActionError(null);
              setDemoteTarget(user);
            }
          : undefined,
      reset: () => {
        setActionError(null);
        setCopied(false);
        setTempPassword(null);
        setResetTarget(user);
      },
      suspend: () => {
        setActionError(null);
        setSuspendTarget(user);
      },
      locked: rowActionsDisabled(user),
      self: user.id === viewerId,
      active: user.status === "active",
    };
  }

  // Members have no term; owner and president never end (2026-12-10).
  // 일반 부원은 임기가 없고, owner·회장은 무기한이다 (2026-12-10).
  function term(user: AdminUserOut) {
    if (user.role === "member") return "-";
    if (user.role === "staff") return <StaffTerm expiresAt={user.expires_at} onEdit={() => openTerm(user)} />;
    return "무기한";
  }

  const counts = accountCounts(users);
  // The 중지 pill comes and goes; if it goes while chosen, fall back to 전체.
  // 중지 알약은 생겼다 사라진다. 고른 채로 사라지면 전체로 돌아간다.
  const shownFilter = filter === "suspended" && counts.suspended === 0 ? "all" : filter;
  const shown = filterAccounts(users, shownFilter, query);
  const pills: { key: AccountFilter; label: string }[] = [
    { key: "all", label: "전체" },
    { key: "executive", label: "집행부" },
    { key: "member", label: "일반 부원" },
    ...(counts.suspended > 0 ? [{ key: "suspended" as const, label: "중지" }] : []),
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative block sm:w-72">
          <span className="sr-only">계정 검색</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-taupe" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="이름 또는 이메일 검색..."
            className="h-9 w-full rounded-lg border border-hairline bg-canvas pr-3 pl-8 text-body-sm text-ink placeholder:text-taupe focus-visible:border-primary focus-visible:outline-none"
          />
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label="역할" className="flex flex-wrap gap-1.5">
            {pills.map((pill) => {
              const on = pill.key === shownFilter;
              return (
                <button
                  key={pill.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(pill.key)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1 rounded-full border px-3 text-caption transition-colors",
                    on
                      ? "border-primary bg-primary text-on-primary"
                      : pill.key === "suspended"
                        ? "border-semantic-error/30 bg-canvas text-semantic-error hover:border-semantic-error/60"
                        : "border-hairline bg-canvas text-mocha hover:border-hairline-strong hover:text-ink",
                  )}
                >
                  {pill.label}{" "}
                  <span className="tabular-nums opacity-70">{counts[pill.key]}</span>
                </button>
              );
            })}
          </div>
          <span className="ml-1 text-caption text-taupe">총 {users.length}명</span>
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-card-border bg-canvas p-6 text-center text-body-sm text-taupe">
          맞는 계정이 없습니다.
        </p>
      ) : (
        <>
          {/* Phones: one card per account, 정보 수정 inside the menu (운하 2026-12-13).
              휴대폰: 계정마다 카드 하나, 정보 수정은 메뉴 안 (운하 2026-12-13). */}
          <ul data-account-cards className="flex flex-col overflow-hidden rounded-xl border border-card-border bg-canvas md:hidden">
            {shown.map((user) => (
              <li key={user.id} className="flex items-start gap-3 border-b border-hairline-soft px-4 py-3 last:border-b-0">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="min-w-0">
                    <div className="font-medium break-words text-ink">{displayName(user, "admin")}</div>
                    <div className="truncate text-caption text-taupe">{user.email}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-taupe">
                    <span className="flex flex-wrap items-center gap-1">
                      <RoleBadge role={user.role} />
                      {user.role === "member" && user.can_edit_pantry && <PantryBadge />}
                    </span>
                    <StatusDot status={user.status} />
                    {user.title && <span>{user.title}</span>}
                    {user.role !== "member" && <span className="inline-flex items-center gap-1">임기 {term(user)}</span>}
                  </div>
                </div>
                <AccountMenu name={displayName(user, "admin")} actions={actionsFor(user, true)} />
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-xl border border-card-border bg-canvas md:block">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-hairline bg-surface text-caption-bold whitespace-nowrap text-taupe">
                  <th className="px-4 py-2.5">이름</th>
                  <th className="px-4 py-2.5">직책</th>
                  <th className="px-4 py-2.5">역할</th>
                  <th className="px-4 py-2.5">상태</th>
                  <th className="px-4 py-2.5">임기 만료</th>
                  {/* Tablet width: 최근 접속 steps aside so names and emails stay on one line.
                      태블릿 폭: 이름·이메일이 한 줄에 남도록 최근 접속을 숨긴다. */}
                  <th className="hidden px-4 py-2.5 lg:table-cell">최근 접속</th>
                  <th className="px-4 py-2.5">
                    <span className="sr-only">액션</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((user) => (
                  <tr key={user.id} className="border-b border-hairline-soft transition-colors last:border-b-0 hover:bg-surface/60">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-ink">{displayName(user, "admin")}</div>
                      <div className="text-caption text-taupe">{user.email}</div>
                    </td>
                    <td className="px-4 py-2.5 text-taupe">{user.title ?? "-"}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <RoleBadge role={user.role} />
                        {user.role === "member" && user.can_edit_pantry && <PantryBadge />}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusDot status={user.status} />
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-taupe tabular-nums">{term(user)}</td>
                    <td className="hidden px-4 py-2.5 whitespace-nowrap text-taupe lg:table-cell">
                      {user.last_seen_at ? formatRelativeTime(user.last_seen_at) : "-"}
                    </td>
                    <td className="py-2 pr-3 pl-2 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={rowActionsDisabled(user)}
                          onClick={() => openEdit(user)}
                          className="h-7 px-2.5 text-caption"
                        >
                          정보 수정
                        </Button>
                        <AccountMenu name={displayName(user, "admin")} actions={actionsFor(user, false)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {pantryError && <p className="text-body-sm text-semantic-error">{pantryError}</p>}

      <Dialog open={!!editTarget} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>정보 수정 — {editTarget?.name}</DialogTitle>
            <DialogDescription>
              직책은 화면 표시용입니다.
              {viewerRole === "owner" ? " 실명은 오타를 고칠 때만 바꿔 주세요." : " 실명은 owner만 고칠 수 있습니다."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-title">직책</Label>
              <Input
                id="edit-title"
                maxLength={50}
                placeholder="비워 두면 없음"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            {viewerRole === "owner" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-name">실명</Label>
                <Input
                  id="edit-name"
                  maxLength={100}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
            )}
            {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              취소
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                runAction(
                  () => onUpdate(editTarget!.id, editPatch(editTarget!)),
                  () => setEditTarget(null),
                )
              }
            >
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!termTarget} onOpenChange={(o) => !o && setTermTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>임기 수정 — {termTarget?.name}</DialogTitle>
            <DialogDescription>
              이 날이 지나면 일반 부원이 됩니다. 임기를 지금 끝내려면 &lsquo;일반 부원으로&rsquo;를
              누르세요.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            <div className="flex items-end gap-2">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="term-date">만료일</Label>
                <Input
                  id="term-date"
                  type="date"
                  min={today}
                  value={termDate}
                  onChange={(e) => setTermDate(e.target.value)}
                />
              </div>
              <Button
                variant="outline"
                onClick={() =>
                  setTermDate(toDateInputValue(addMonthsClamped(new Date(), ACCOUNT_TERM_MONTHS)))
                }
              >
                +{ACCOUNT_TERM_MONTHS}개월
              </Button>
            </div>
            {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTermTarget(null)}>
              취소
            </Button>
            <Button
              disabled={!termDate || termDate < today || busy}
              onClick={() =>
                runAction(
                  () => onUpdate(termTarget!.id, { expires_at: dateInputToExpiresAt(termDate) }),
                  () => setTermTarget(null),
                )
              }
            >
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!promoteTarget} onOpenChange={(o) => !o && setPromoteTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>집행부로 지정 — {promoteTarget?.name}</DialogTitle>
            <DialogDescription>
              허용된 동아리 자료와 파일 목록을 보고, 집행부 하루 한도로 질문할 수 있게 됩니다.
              임기가 끝나면 다시 일반 부원이 됩니다.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            <div className="flex items-end gap-2">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="promote-date">임기 만료일</Label>
                <Input
                  id="promote-date"
                  type="date"
                  value={promoteDate}
                  onChange={(e) => setPromoteDate(e.target.value)}
                />
              </div>
              <Button
                variant="outline"
                onClick={() =>
                  setPromoteDate(toDateInputValue(addMonthsClamped(new Date(), ACCOUNT_TERM_MONTHS)))
                }
              >
                +{ACCOUNT_TERM_MONTHS}개월
              </Button>
            </div>
            {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPromoteTarget(null)}>
              취소
            </Button>
            <Button
              disabled={!promoteDate || busy}
              onClick={() =>
                runAction(
                  () => onChangeRole(promoteTarget!.id, "staff", dateInputToExpiresAt(promoteDate)),
                  () => setPromoteTarget(null),
                )
              }
            >
              지정
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!demoteTarget} onOpenChange={(o) => !o && setDemoteTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>일반 부원으로 변경 — {demoteTarget?.name}</DialogTitle>
            <DialogDescription>
              동아리 자료·파일 목록이 바로 잠기고, 질문 한도가 일반 부원 기준으로 줄어듭니다. 예전
              대화는 그대로 남습니다.
            </DialogDescription>
          </DialogHeader>
          {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDemoteTarget(null)}>
              취소
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                runAction(
                  () => onChangeRole(demoteTarget!.id, "member", undefined),
                  () => setDemoteTarget(null),
                )
              }
            >
              변경
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!suspendTarget} onOpenChange={(o) => !o && setSuspendTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>
              {suspendTarget?.status === "active" ? "계정 중지" : "계정 재개"} — {suspendTarget?.name}
            </DialogTitle>
            <DialogDescription>
              {suspendTarget?.status === "active"
                ? "중지된 계정은 즉시 로그인과 API 사용이 차단됩니다."
                : "계정을 다시 활성화합니다."}
            </DialogDescription>
          </DialogHeader>
          {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSuspendTarget(null)}>
              취소
            </Button>
            <Button
              variant={suspendTarget?.status === "active" ? "destructive" : "default"}
              disabled={busy}
              onClick={() =>
                runAction(
                  () =>
                    onUpdate(suspendTarget!.id, {
                      status: suspendTarget!.status === "active" ? "suspended" : "active",
                    }),
                  () => setSuspendTarget(null),
                )
              }
            >
              확인
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!resetTarget}
        onOpenChange={(o) => {
          if (!o) {
            setResetTarget(null);
            setTempPassword(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>비밀번호 재설정 — {resetTarget?.name}</DialogTitle>
            <DialogDescription>
              임시 비밀번호를 발급합니다. 대상자는 다음 로그인에서 비밀번호를 반드시 변경해야
              합니다.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            {tempPassword ? (
              <>
                <div className="flex items-center gap-2 rounded-lg border border-card-border bg-surface p-3">
                  <code className="flex-1 break-all font-mono text-body">{tempPassword}</code>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="임시 비밀번호 복사"
                    onClick={copyTempPassword}
                  >
                    <Copy className="size-4" />
                  </Button>
                </div>
                {copied && <p className="text-caption text-semantic-success">복사되었습니다.</p>}
                <p className="text-body-sm text-semantic-error">
                  이 비밀번호는 지금 한 번만 표시됩니다. 카톡·문자로만 전달하고 다른 곳에 기록하지
                  마세요.
                </p>
              </>
            ) : (
              <p className="text-body-sm text-taupe">
                발급된 임시 비밀번호는 이 창에서 한 번만 표시됩니다.
              </p>
            )}
            {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setResetTarget(null);
                setTempPassword(null);
              }}
            >
              닫기
            </Button>
            {!tempPassword && (
              <Button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setActionError(null);
                  try {
                    const result = await onResetPassword(resetTarget!.id);
                    setTempPassword(result.temporary_password);
                  } catch (err) {
                    setActionError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                임시 비밀번호 발급
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
