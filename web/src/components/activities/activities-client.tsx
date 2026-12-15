"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus } from "lucide-react";

import { ActivityCard } from "@/components/activities/activity-card";
import { ActivitySheet } from "@/components/activities/activity-sheet";
import { CupRow } from "@/components/activities/cup-row";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { kindsPresent, semesterLabel } from "@/lib/activities";
import { useRole } from "@/lib/role-context";
import { isExecutive } from "@/lib/roles";
import { useActivities } from "@/lib/use-activities";
import { cn } from "@/lib/utils";
import { ACTIVITY_KINDS, type Activity } from "@/types/activities";

const ALL = "전체";

// The 활동 기록 page (운하 spec, 2026-12-15; ADR-039): a semester's activities as a
// row of tea cups on a tray, then paper cards newest first. Everyone reads; 집행부
// write. No one's name appears anywhere.
// 활동 기록 페이지 (운하 설계, 2026-12-15; ADR-039): 한 학기의 활동을 찻판 위 찻잔 줄로,
// 그 아래 최신순 종이 카드로. 모두 읽고 집행부가 쓴다. 누구의 이름도 나오지 않는다.
export function ActivitiesClient() {
  const role = useRole();
  // null = /auth/me failed: show the buttons and let the API decide.
  // null = /auth/me 실패: 버튼을 보여 주고 API가 판단하게 둔다.
  const canWrite = role === null || isExecutive(role);
  const { semesters, semester, setSemester, activities, error, loading, save, remove } = useActivities();
  const [kind, setKind] = useState<string>(ALL);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [deleting, setDeleting] = useState<Activity | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const list = activities ?? [];
  const kinds = kindsPresent(list, ACTIVITY_KINDS);
  const shown = kind === ALL ? list : list.filter((a) => a.kind === kind);

  const pick = (activity: Activity) => {
    if (kind !== ALL && activity.kind !== kind) setKind(ALL);
    setOpenId(activity.id);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    requestAnimationFrame(() => {
      const card = document.getElementById(`activity-${activity.id}`);
      card?.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "start" });
      card?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus({ preventScroll: true });
    });
  };

  const openSheet = (activity: Activity | null) => {
    setEditing(activity);
    setSheetOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await remove(deleting);
      setDeleting(null);
      setOpenId(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "지우지 못했습니다.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-20 sm:px-6">
      <Link
        href="/history"
        className="mt-4 inline-flex items-center gap-1 text-caption text-mocha hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5" />
        연혁
      </Link>
      <header className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-heading text-4xl font-bold text-ink">활동 기록</h1>
        {canWrite && (
          <Button onClick={() => openSheet(null)}>
            <Plus aria-hidden="true" />
            활동 기록
          </Button>
        )}
      </header>

      <section aria-label="학기" className="tea-tray mt-6 rounded-2xl border border-hairline px-4 pt-4 pb-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label className="flex items-center gap-2">
            <span className="sr-only">학기</span>
            <select
              value={semester ?? ""}
              disabled={!semesters}
              onChange={(e) => {
                setSemester(e.target.value);
                setKind(ALL);
                setOpenId(null);
              }}
              className="h-8 rounded-md border border-hairline-strong bg-canvas/80 px-2 font-heading text-body font-bold text-ink"
            >
              {(semesters?.semesters ?? (semester ? [semester] : [])).map((s) => (
                <option key={s} value={s}>
                  {semesterLabel(s)}
                </option>
              ))}
            </select>
          </label>
          {activities && <span className="text-body-sm text-mocha">활동 {activities.length}개</span>}
        </div>
        <div className="mt-3">
          {loading && <p className="py-6 text-body-sm text-mocha">불러오는 중…</p>}
          {error && (
            <p role="alert" className="py-6 text-body-sm text-semantic-error">
              {error}
            </p>
          )}
          {activities && list.length === 0 && (
            <div className="py-6">
              <p className="text-body text-ink">이 학기에는 아직 기록이 없습니다.</p>
              {canWrite && (
                <p className="mt-1 text-body-sm text-mocha">오른쪽 위 ‘활동 기록’ 버튼으로 첫 기록을 남겨 보세요.</p>
              )}
            </div>
          )}
          {list.length > 0 && <CupRow activities={list} onPick={pick} />}
        </div>
      </section>

      {kinds.length > 1 && (
        <div role="group" aria-label="종류" className="mt-6 flex flex-wrap gap-1.5">
          {[ALL, ...kinds].map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "rounded-full border px-3 py-1 text-body-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                kind === k
                  ? "border-primary bg-primary text-on-primary"
                  : "border-hairline-strong bg-canvas text-ink hover:border-primary hover:text-primary",
              )}
            >
              {k}
            </button>
          ))}
        </div>
      )}

      {shown.length > 0 && (
        <ul aria-label="기록 목록" className="mt-4 space-y-3">
          {shown.map((activity) => (
            <li key={activity.id}>
              <ActivityCard
                activity={activity}
                open={openId === activity.id}
                onToggle={() => setOpenId((prev) => (prev === activity.id ? null : activity.id))}
                canWrite={canWrite}
                onEdit={() => openSheet(activity)}
                onDelete={() => {
                  setDeleteError(null);
                  setDeleting(activity);
                }}
              />
            </li>
          ))}
        </ul>
      )}

      {canWrite && (
        <ActivitySheet
          open={sheetOpen}
          activity={editing}
          onClose={() => setSheetOpen(false)}
          onSave={async (body) => {
            const saved = await save(body, editing?.id ?? null);
            setKind(ALL);
            setOpenId(saved.id);
          }}
        />
      )}

      <Dialog open={deleting !== null} onOpenChange={(next) => !next && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>이 기록을 지울까요?</DialogTitle>
            <DialogDescription>
              {deleting?.title} 기록을 지웁니다. 지운 기록은 되돌릴 수 없습니다. 찻장 재고는 그대로입니다.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="text-body-sm text-semantic-error">
              {deleteError}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              취소
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              삭제
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
