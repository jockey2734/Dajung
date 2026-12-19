"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";

import { ActivityCard } from "@/components/activities/activity-card";
import { ActivitySheet } from "@/components/activities/activity-sheet";
import { CupRow, TeaCup } from "@/components/activities/cup-row";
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

  // Quick navigation (Ctrl+K) opens /activities?semester=…#activity-<id>: switch
  // to that semester, clear the kind filter, scroll to the card and flash a ring
  // (운하 2026-12-18).
  // 빠른 이동(Ctrl+K)은 /activities?semester=…#activity-<id>로 연다: 그 학기로 바꾸고
  // 종류 거르기를 풀고 카드로 굴려 내려가 반짝 고리를 보여 준다 (운하 2026-12-18).
  const [targetId, setTargetId] = useState<string | null>(null);
  const [wantedSemester, setWantedSemester] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const focusedRef = useRef(0);

  useEffect(() => {
    const syncFromUrl = () => {
      const match = window.location.hash.match(/^#activity-(.+)$/);
      setTargetId(match ? decodeURIComponent(match[1]) : null);
      setWantedSemester(new URLSearchParams(window.location.search).get("semester"));
      setFocusTick((n) => n + 1);
    };
    syncFromUrl();
    window.addEventListener("hashchange", syncFromUrl);
    window.addEventListener("popstate", syncFromUrl);
    return () => {
      window.removeEventListener("hashchange", syncFromUrl);
      window.removeEventListener("popstate", syncFromUrl);
    };
  }, []);

  useEffect(() => {
    if (!wantedSemester || !semesters) return;
    if (semesters.semesters.includes(wantedSemester) && semester !== wantedSemester) {
      setSemester(wantedSemester);
      setKind(ALL);
      setOpenId(null);
    }
  }, [wantedSemester, semesters, semester, setSemester]);

  useEffect(() => {
    if (!targetId || !activities || focusedRef.current === focusTick) return;
    if (wantedSemester && semesters && semester !== wantedSemester) return;
    const target = activities.find((activity) => activity.id === targetId);
    if (!target) return;
    if (kind !== ALL && target.kind !== kind) {
      setKind(ALL);
      return;
    }
    const card = document.getElementById(`activity-${targetId}`);
    if (!card) return;
    focusedRef.current = focusTick;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    card.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "start" });
    card.focus({ preventScroll: true });
    card.classList.add("ring-2", "ring-primary", "ring-offset-2", "ring-offset-canvas");
    card.setAttribute("data-activity-focus", "true");
    window.setTimeout(() => {
      card.classList.remove("ring-2", "ring-primary", "ring-offset-2", "ring-offset-canvas");
      card.removeAttribute("data-activity-focus");
    }, 2400);
  }, [targetId, focusTick, activities, semester, wantedSemester, semesters, kind]);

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
      card?.focus({ preventScroll: true });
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
      {/* The page name stays for screen readers and the outline; on screen the 활동 tab
          already says it (운하 brief, 2026-12-16).
          페이지 이름은 화면 읽기와 문서 개요용으로 남긴다. 화면에서는 활동 탭이 이미
          말해 준다 (운하 브리프, 2026-12-16). */}
      <h1 className="sr-only">활동 기록</h1>

      {/* One utility row: semester and count on the left, the write button on the right.
          도구 줄 하나: 왼쪽에 학기와 개수, 오른쪽에 쓰기 버튼. */}
      <div data-activities-bar="" className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label>
            <span className="sr-only">학기</span>
            <select
              value={semester ?? ""}
              disabled={!semesters}
              onChange={(e) => {
                setSemester(e.target.value);
                setKind(ALL);
                setOpenId(null);
              }}
              className="h-9 rounded-lg border border-hairline-strong bg-canvas px-2.5 font-heading text-body font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
        {canWrite && (
          <Button onClick={() => openSheet(null)}>
            <Plus aria-hidden="true" />
            활동 기록
          </Button>
        )}
      </div>

      {/* One warm-white paper sheet: the semester cups, the kind filter, then the journal
          rows split by 1px hairlines (운하 brief, 2026-12-16; was a striped tray and boxes).
          따뜻한 흰 종이 한 장: 학기 찻잔 줄, 종류 거르기, 그리고 1px 선으로 나눈 일지 줄
          (운하 브리프, 2026-12-16. 예전엔 줄무늬 찻판과 상자). */}
      <section
        aria-label="학기 기록"
        data-activities-paper=""
        className="mt-4 rounded-2xl border border-hairline bg-canvas shadow-xs"
      >
        {loading && <p className="px-5 py-12 text-center text-body-sm text-mocha sm:px-7">불러오는 중…</p>}
        {error && (
          <p role="alert" className="px-5 py-12 text-center text-body-sm text-semantic-error sm:px-7">
            {error}
          </p>
        )}
        {activities && list.length === 0 && (
          <div data-activities-empty="" className="flex flex-col items-center px-6 py-14 text-center">
            <span aria-hidden="true" className="grid size-12 place-items-center rounded-full bg-primary-soft">
              <TeaCup family={null} className="[&_path]:stroke-primary" />
            </span>
            <p className="mt-4 text-body font-medium text-ink">이 학기에는 아직 기록이 없습니다.</p>
            {canWrite && (
              <>
                <p className="mt-1 text-body-sm text-mocha">
                  그날 나눈 차, 맛·향, 동아리 활동 메모를 학기별로 남겨 보세요.
                </p>
                <Button className="mt-5" onClick={() => openSheet(null)}>
                  <Plus aria-hidden="true" />첫 활동 기록 남기기
                </Button>
              </>
            )}
          </div>
        )}

        {list.length > 0 && (
          <div className="border-b border-hairline px-5 pt-4 pb-2 sm:px-7">
            <CupRow activities={list} onPick={pick} />
          </div>
        )}

        {kinds.length > 1 && (
          <div role="group" aria-label="종류" className="flex flex-wrap gap-1.5 px-5 pt-5 sm:px-7">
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
          <ul aria-label="기록 목록" className="divide-y divide-hairline px-5 sm:px-7">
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
      </section>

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
