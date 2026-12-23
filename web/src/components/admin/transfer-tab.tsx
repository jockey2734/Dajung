"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
import { flashToast } from "@/components/shell/toast-provider";
import { formatRelativeTime } from "@/lib/relative-time";
import { cn } from "@/lib/utils";
import { useEdgeFade } from "@/lib/use-edge-fade";
import type { AdminUserOut, PresidentTransferOut, PresidentUserOut, Role } from "@/types/admin";

const TRANSFER_ERROR_FALLBACK = "권한 이양에 실패했습니다.";

export function TransferTab({
  viewerRole,
  president,
  users,
  transfers,
  onTransfer,
}: {
  viewerRole: Role;
  president: PresidentUserOut | null;
  users: AdminUserOut[];
  transfers: PresidentTransferOut[];
  onTransfer: (toUserId: string, note: string) => Promise<void>;
}) {
  const router = useRouter();
  // Phones: fade the table's edge that still hides columns (운하 2026-12-23).
  // 휴대폰: 아직 숨은 열이 있는 표 끝을 흐린다 (운하 2026-12-23).
  const tableFade = useEdgeFade<HTMLDivElement>();
  const [open, setOpen] = useState(false);
  // Two-step arming (webapp-spec S20): the first click only reveals the
  // warning; the actual API call needs a second click on the confirm copy.
  // 2단계 무장 (webapp-spec S20): 첫 클릭은 경고만 펼치고, 실제 API 호출은
  // 확인 문구 버튼을 한 번 더 클릭해야 나간다.
  const [armed, setArmed] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const candidates = users.filter((u) => u.role === "staff" && u.status === "active");
  // What the transfer does, shown from the start in amber, red once armed (2026-12-13).
  // 이양이 하는 일. 처음부터 주황으로 보이고, 무장하면 빨강 (2026-12-13).
  const consequence =
    viewerRole === "president"
      ? "이양 즉시 본인의 관리자 권한이 사라집니다."
      : president === null
        ? "임명 즉시 해당 운영진이 관리자(회장) 권한을 갖습니다."
        : "이양 즉시 기존 회장의 관리자 권한이 사라집니다."

  function resetDialog(nextOpen: boolean) {
    setOpen(nextOpen);
    setArmed(false);
    setFormError(null);
    if (!nextOpen) {
      setTargetId("");
      setNote("");
    }
  }

  async function confirmTransfer() {
    if (!targetId || submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await onTransfer(targetId, note);
      if (viewerRole === "president") {
        // The viewer just demoted themselves — every further admin call
        // would 403, so leave immediately (spec: exit to /chat + toast).
        // 방금 스스로를 강등했다 — 이후 모든 admin 호출이 403이므로 즉시
        // 이탈한다 (명세: /chat 이탈 + 토스트).
        flashToast("권한 이양이 완료되었습니다. 관리자 권한이 해제되었습니다.");
        router.push("/chat");
        return;
      }
      resetDialog(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : TRANSFER_ERROR_FALLBACK);
      setArmed(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center gap-4 rounded-xl border border-card-border bg-canvas p-4 sm:p-5">
        {president ? (
          <>
            {/* Espresso monogram, the hall of fame's family on a light page (운하 2026-12-13).
                명예의 전당과 같은 계열의 에스프레소 모노그램, 밝은 화면용 (운하 2026-12-13). */}
            <span
              aria-hidden
              data-monogram
              className="grid size-12 shrink-0 place-items-center rounded-full border border-monogram-ring/60 bg-monogram font-heading text-heading-4 font-bold text-monogram-ink shadow-[inset_0_0_14px_var(--color-monogram-glow)]"
            >
              {Array.from(president.name)[0]}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 className="text-caption-bold text-taupe">현재 회장</h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-heading-4 font-bold text-ink">{president.name}</span>
                {/* Presidents are open-ended (2026-12-10). */}
                {/* 회장은 무기한이다 (2026-12-10). */}
                <span className="rounded-full bg-primary-soft px-2 py-0.5 text-caption-bold text-primary">
                  현직 회장 · 임기 무기한
                </span>
              </div>
              <span className="truncate text-body-sm text-taupe">{president.email}</span>
            </div>
          </>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="text-caption-bold text-taupe">현재 회장</h2>
            <p className="text-body text-taupe">임명된 회장이 없습니다.</p>
          </div>
        )}
        <Button onClick={() => resetDialog(true)}>권한 이양</Button>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-heading-4 text-ink">이양 이력</h2>
        {transfers.length === 0 ? (
          <p className="text-body-sm text-taupe">이양 기록이 없습니다.</p>
        ) : (
          <div
            ref={tableFade.ref}
            onScroll={tableFade.onScroll}
            className={cn("overflow-x-auto border-b border-hairline", tableFade.fadeClass)}
          >
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-hairline-strong text-caption-bold whitespace-nowrap text-taupe">
                  <th className="px-4 py-2.5">일시</th>
                  <th className="px-4 py-2.5">이전 회장</th>
                  <th className="px-4 py-2.5">새 회장</th>
                  <th className="px-4 py-2.5">처리자</th>
                  <th className="px-4 py-2.5">메모</th>
                </tr>
              </thead>
              <tbody>
                {transfers.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-hairline-soft transition-colors last:border-b-0 hover:bg-surface"
                  >
                    {/* Exact time in the cell, "N일 전" on hover (2026-12-13).
                        칸에는 정확한 시각, 마우스를 올리면 "N일 전" (2026-12-13). */}
                    <td
                      className="whitespace-nowrap px-4 py-2.5 text-mocha tabular-nums"
                      title={formatRelativeTime(row.created_at)}
                    >
                      {formatStamp(row.created_at)}
                    </td>
                    <td className="px-4 py-2.5">
                      {row.from_user?.name ?? (
                        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-caption-bold whitespace-nowrap text-primary">
                          최초 임명
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-ink">{row.to_user.name}</td>
                    <td className="px-4 py-2.5">{row.actor.name}</td>
                    <td className="px-4 py-2.5 text-taupe">{row.note ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={open} onOpenChange={resetDialog}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>회장 권한 이양</DialogTitle>
            <DialogDescription>
              차기 회장에게 관리자 권한을 넘깁니다. 이력은 영구 보존됩니다.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="transfer-target">차기 회장</Label>
              <select
                id="transfer-target"
                value={targetId}
                onChange={(e) => {
                  setTargetId(e.target.value);
                  setArmed(false);
                }}
                className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">운영진 선택</option>
                {candidates.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="transfer-note">인계 메모 (선택)</Label>
              <Input
                id="transfer-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                placeholder="예: 2027학년도 회장"
              />
            </div>
            <div
              role={armed ? "alert" : undefined}
              data-armed={armed}
              className={cn(
                "rounded-lg border p-3 text-body-sm transition-colors",
                armed
                  ? "border-semantic-error bg-semantic-error-soft text-semantic-error"
                  : "border-amber-line bg-amber-soft text-amber-ink",
              )}
            >
              {armed ? `${consequence} 계속하려면 아래 확인 버튼을 다시 눌러 주세요.` : consequence}
            </div>
            {formError && <p className="text-body-sm text-semantic-error">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => resetDialog(false)}>
              취소
            </Button>
            {armed ? (
              <Button variant="destructive" disabled={!targetId || submitting} onClick={confirmTransfer}>
                권한 이양 확인
              </Button>
            ) : (
              <Button disabled={!targetId} onClick={() => setArmed(true)}>
                권한 이양
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// "2026.12.08 14:30" in the viewer's time zone.
// 보는 사람 시간대로 "2026.12.08 14:30".
function formatStamp(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
