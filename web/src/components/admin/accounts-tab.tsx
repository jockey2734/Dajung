"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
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
import { ROLE_LABELS } from "@/lib/roles";
import type { AdminUserOut, AdminUserPatch, Role } from "@/types/admin";

const ACTION_ERROR_FALLBACK = "요청을 처리하지 못했습니다.";

function RoleBadge({ role }: { role: Role }) {
  const style =
    role === "owner"
      ? "bg-espresso text-cream"
      : role === "president"
        ? "bg-primary text-on-primary"
        : role === "staff"
          ? "bg-surface text-taupe border border-hairline"
          : "bg-canvas text-taupe border border-dashed border-hairline";
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-caption-bold ${style}`}>
      {ROLE_LABELS[role]}
    </span>
  );
}

// Only staff have an end date (ADR-034, 2026-12-10). Tapping it opens the edit
// dialog, since on a phone the action column sits far to the right. A passed date
// stays red until the account turns into a member at its next request.
// 만료일은 집행부만 있다 (ADR-034, 2026-12-10). 휴대폰에서는 액션 칸이 멀리 오른쪽에
// 있어서 날짜를 눌러도 수정 창이 열린다. 지난 날짜는 다음 요청 때 일반 부원이 될
// 때까지 빨갛게 보인다.
function StaffTerm({ expiresAt, onEdit }: { expiresAt: string | null; onEdit: () => void }) {
  const day = expiresAt ? expiresAt.slice(0, 10) : "없음";
  const passed = expiresAt !== null && new Date(expiresAt).getTime() < Date.now();
  return (
    <button
      type="button"
      aria-label={`${day} 임기 수정`}
      onClick={onEdit}
      className={`underline decoration-dotted underline-offset-4 hover:text-ink ${
        passed ? "text-semantic-error" : ""
      }`}
    >
      {day}
    </button>
  );
}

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

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-lg border border-card-border bg-canvas">
        <table className="w-full border-collapse text-left text-body-sm">
          <thead>
            <tr className="border-b border-hairline bg-surface text-caption-bold text-taupe">
              <th className="px-4 py-2.5">이름</th>
              <th className="px-4 py-2.5">직책</th>
              <th className="px-4 py-2.5">역할</th>
              <th className="px-4 py-2.5">상태</th>
              <th className="px-4 py-2.5">임기 만료</th>
              <th className="px-4 py-2.5">최근 접속</th>
              <th className="px-4 py-2.5">액션</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const disabled = rowActionsDisabled(user);
              return (
                <tr key={user.id} className="border-b border-hairline last:border-b-0">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-ink">{displayName(user, "admin")}</div>
                    <div className="text-caption text-taupe">{user.email}</div>
                  </td>
                  <td className="px-4 py-2.5 text-taupe">{user.title ?? "-"}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <RoleBadge role={user.role} />
                      {user.role === "member" && user.can_edit_pantry && (
                        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-caption text-primary">
                          찻장 편집
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    {user.status === "active" ? (
                      <span className="text-semantic-success">활성</span>
                    ) : (
                      <span className="text-semantic-error">중지</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-taupe">
                    {/* Members have no term; owner and president never end (2026-12-10). */}
                    {/* 일반 부원은 임기가 없고, owner·회장은 무기한이다 (2026-12-10). */}
                    {user.role === "member" ? (
                      "-"
                    ) : user.role === "staff" ? (
                      <StaffTerm expiresAt={user.expires_at} onEdit={() => openTerm(user)} />
                    ) : (
                      "무기한"
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-taupe">
                    {user.last_seen_at ? formatRelativeTime(user.last_seen_at) : "-"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => openEdit(user)}
                      >
                        정보 수정
                      </Button>
                      {user.role === "staff" && (
                        <Button variant="ghost" size="sm" onClick={() => openTerm(user)}>
                          임기 수정
                        </Button>
                      )}
                      {user.role === "member" && (
                        <Button variant="ghost" size="sm" onClick={() => openPromote(user)}>
                          집행부로 지정
                        </Button>
                      )}
                      {user.role === "member" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-pressed={user.can_edit_pantry}
                          disabled={pantryBusyId === user.id}
                          onClick={() => togglePantry(user)}
                        >
                          {user.can_edit_pantry ? "찻장 편집 끄기" : "찻장 편집 허락"}
                        </Button>
                      )}
                      {user.role === "staff" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setActionError(null);
                            setDemoteTarget(user);
                          }}
                        >
                          일반 부원으로
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled || user.id === viewerId}
                        onClick={() => {
                          setActionError(null);
                          setSuspendTarget(user);
                        }}
                      >
                        {user.status === "active" ? "중지" : "재개"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => {
                          setActionError(null);
                          setCopied(false);
                          setTempPassword(null);
                          setResetTarget(user);
                        }}
                      >
                        비번 재설정
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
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
