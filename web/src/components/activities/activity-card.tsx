"use client";

import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";

import { dateLabel, LIQUOR_CLASS, placeLine } from "@/lib/activities";
import { cn } from "@/lib/utils";
import type { Activity, ActivityTea } from "@/types/activities";

// A tea chip: a liquor dot and the name. Teas still in 찻장 link there; the API keeps
// the name of one that has since left (ADR-039).
// 차 칩: 찻물 점과 이름. 찻장에 아직 있으면 찻장으로 가는 링크, 빠진 차는 이름만 남는다 (ADR-039).
export function TeaChip({ tea, order }: { tea: ActivityTea; order?: number }) {
  const body = (
    <>
      {order !== undefined && <span className="tabular-nums text-mocha">{order}</span>}
      <svg viewBox="0 0 8 8" aria-hidden="true" className={cn("size-2 shrink-0", LIQUOR_CLASS[tea.family])}>
        <circle cx="4" cy="4" r="4" fill="currentColor" />
      </svg>
      <span className="min-w-0 break-words">{tea.name}</span>
      <span className="sr-only">({tea.family})</span>
    </>
  );
  const chip =
    "inline-flex max-w-full items-center gap-1.5 rounded-full border border-hairline-strong bg-canvas px-2.5 py-0.5 text-body-sm text-ink";
  if (tea.in_pantry) {
    return (
      <Link
        href="/pantry"
        title="찻장에서 보기"
        className={cn(
          chip,
          "hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        )}
      >
        {body}
      </Link>
    );
  }
  return <span className={chip}>{body}</span>;
}

// One record as a paper card. Pressing the head opens it in place: teas in the order
// served, taste words, the whole note, and 수정·삭제 for 집행부.
// 기록 하나를 종이 카드로. 머리를 누르면 그 자리에서 펼쳐진다: 나온 순서대로 차, 맛·향
// 단어, 메모 전체, 집행부에게는 수정·삭제.
export function ActivityCard({
  activity,
  open,
  onToggle,
  canWrite,
  onEdit,
  onDelete,
}: {
  activity: Activity;
  open: boolean;
  onToggle: () => void;
  canWrite: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const bodyId = `activity-body-${activity.id}`;
  const meta = placeLine(activity);
  return (
    <article
      id={`activity-${activity.id}`}
      className="scroll-mt-24 rounded-xl border border-hairline bg-canvas shadow-[0_1px_0_var(--color-hairline)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
        className="flex w-full items-start gap-4 rounded-xl px-5 py-4 text-left hover:bg-surface-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-body-sm font-medium tabular-nums text-ink">
              {dateLabel(activity.start_date, activity.end_date)}
            </span>
            <span className="rounded-full bg-primary-soft px-2 py-0.5 text-caption text-primary">{activity.kind}</span>
          </div>
          <h2 className="mt-1.5 font-heading text-xl font-bold text-pretty text-ink [overflow-wrap:anywhere]">{activity.title}</h2>
          {meta && <p className="mt-0.5 text-body-sm text-mocha">{meta}</p>}
          {!open && activity.note && (
            <p className="mt-2 line-clamp-3 text-body-sm whitespace-pre-line text-ink/85">{activity.note}</p>
          )}
        </div>
        <ChevronDown
          aria-hidden="true"
          className={cn("mt-1 size-4 shrink-0 text-mocha motion-safe:transition-transform", open && "rotate-180")}
        />
      </button>
      {!open && activity.teas.length > 0 && (
        <ul aria-label="나온 차" className="flex flex-wrap gap-1.5 px-5 pb-4">
          {activity.teas.map((tea, index) => (
            <li key={index} className="max-w-full">
              <TeaChip tea={tea} />
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div id={bodyId} className="space-y-4 border-t border-hairline-soft px-5 pt-4 pb-5">
          {activity.teas.length > 0 && (
            <section>
              <h3 className="text-caption font-medium text-mocha">나온 차</h3>
              <ol className="mt-1.5 flex flex-wrap gap-1.5">
                {activity.teas.map((tea, index) => (
                  <li key={index} className="max-w-full">
                    <TeaChip tea={tea} order={index + 1} />
                  </li>
                ))}
              </ol>
            </section>
          )}
          {activity.tastes.length > 0 && (
            <section>
              <h3 className="text-caption font-medium text-mocha">맛·향</h3>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {activity.tastes.map((taste) => (
                  <li key={taste} className="rounded-full bg-surface px-2.5 py-0.5 text-body-sm text-ink">
                    {taste}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {activity.note && (
            <div className="markdown-content text-body-sm text-ink [overflow-wrap:anywhere]">
              <ReactMarkdown>{activity.note}</ReactMarkdown>
            </div>
          )}
          {canWrite && (
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline-strong px-3 py-1.5 text-body-sm text-ink hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Pencil aria-hidden="true" className="size-3.5" />
                수정
              </button>
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-body-sm text-semantic-error hover:bg-semantic-error-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
                삭제
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
