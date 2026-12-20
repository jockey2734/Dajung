"use client";

import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { MARKDOWN_COMPONENTS, MARKDOWN_PLUGINS } from "@/lib/markdown";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";

import { entryDate, LIQUOR_CLASS, noteIsLong, placeLine } from "@/lib/activities";
import { cn } from "@/lib/utils";
import type { Activity, ActivityTea } from "@/types/activities";

// One tea as a sage chip with its liquor-colour dot; a tea still in 찻장 links there
// (운하 brief, 2026-12-16: sage-tinted, no outline).
// 차 하나를 찻물 색 점이 있는 옅은 세이지 칩으로. 찻장에 아직 있는 차는 찻장으로 이어진다
// (운하 브리프, 2026-12-16: 세이지 바탕, 테두리 없음).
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
    "inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-0.5 text-body-sm text-ink";
  if (tea.in_pantry) {
    return (
      <Link
        href="/pantry"
        title="찻장에서 보기"
        className={cn(
          chip,
          "transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        )}
      >
        {body}
      </Link>
    );
  }
  return <span className={chip}>{body}</span>;
}

// Quiet icon buttons: on a mouse they appear when the row is hovered or holds focus;
// on touch (no hover) they always show.
// 조용한 아이콘 버튼: 마우스에서는 줄에 올리거나 초점이 있을 때 보이고, 터치(hover 없음)
// 에서는 늘 보인다.
const ACTION =
  "grid size-8 place-items-center rounded-md text-mocha transition-[opacity,color,background-color] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(hover:hover)]:opacity-0 group-hover/entry:opacity-100 group-focus-within/entry:opacity-100";

// One activity as a journal row (운하 brief, 2026-12-16; was a boxed card): the date in
// its own column on the left, then the kind and title, place, the teas as sage chips,
// the 맛·향 words and the memo, split from the next row by a 1px hairline. A long memo
// folds under 더 보기; picking its cup opens it.
// 활동 하나를 일지 줄 하나로 (운하 브리프, 2026-12-16. 예전엔 상자 카드): 왼쪽 단에 날짜,
// 오른쪽에 종류와 제목, 장소, 세이지 칩의 차, 맛·향, 메모. 다음 줄과는 1px 선으로
// 나눈다. 긴 메모는 더 보기로 접히고, 그 찻잔을 누르면 펼쳐진다.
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
  const noteId = `activity-note-${activity.id}`;
  const titleId = `activity-title-${activity.id}`;
  const meta = placeLine(activity);
  const date = entryDate(activity.start_date, activity.end_date);
  const folds = activity.note !== null && noteIsLong(activity.note);
  return (
    <article
      id={`activity-${activity.id}`}
      aria-labelledby={titleId}
      tabIndex={-1}
      className="group/entry grid scroll-mt-24 outline-none grid-cols-[3.75rem_minmax(0,1fr)] gap-x-4 py-6 sm:grid-cols-[5rem_minmax(0,1fr)] sm:gap-x-5"
    >
      <p data-entry-date="" className="flex flex-col pt-0.5 leading-tight">
        <time dateTime={activity.start_date} className="font-heading text-xl font-bold whitespace-nowrap tabular-nums text-ink sm:text-2xl">
          {date.day}
        </time>
        <span className="mt-1 text-caption text-mocha">{date.weekday}</span>
        {date.until && (
          <time dateTime={activity.end_date ?? undefined} className="text-caption tabular-nums text-mocha">
            {date.until}
          </time>
        )}
      </p>

      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-caption font-medium text-primary">{activity.kind}</span>
            <h2
              id={titleId}
              className="mt-0.5 font-heading text-xl font-bold text-pretty text-ink [overflow-wrap:anywhere]"
            >
              {activity.title}
            </h2>
            {meta && <p className="mt-0.5 text-body-sm text-mocha">{meta}</p>}
          </div>
          {canWrite && (
            <div data-entry-actions="" className="-mt-1 -mr-2 flex shrink-0">
              <button
                type="button"
                aria-label={`${activity.title} 수정`}
                title="수정"
                onClick={onEdit}
                className={cn(ACTION, "hover:bg-surface hover:text-ink")}
              >
                <Pencil aria-hidden="true" className="size-4" />
              </button>
              <button
                type="button"
                aria-label={`${activity.title} 삭제`}
                title="삭제"
                onClick={onDelete}
                className={cn(ACTION, "hover:bg-semantic-error-soft hover:text-semantic-error")}
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </button>
            </div>
          )}
        </div>

        {activity.teas.length > 0 && (
          <ol aria-label="나온 차" className="mt-3 flex flex-wrap gap-1.5">
            {activity.teas.map((tea, index) => (
              <li key={index} className="max-w-full">
                <TeaChip tea={tea} order={activity.teas.length > 1 ? index + 1 : undefined} />
              </li>
            ))}
          </ol>
        )}

        {activity.tastes.length > 0 && (
          <p data-entry-tastes="" className="mt-2.5 text-body-sm text-mocha">
            <span className="mr-2 text-caption font-medium text-taupe">맛·향</span>
            {activity.tastes.map((taste, index) => (
              <span key={taste}>
                {index > 0 && <span aria-hidden="true"> · </span>}
                <span className="text-ink">{taste}</span>
              </span>
            ))}
          </p>
        )}

        {activity.note && (
          <div className="mt-3">
            <div
              id={noteId}
              className={cn(
                "markdown-content text-body text-ink/90 [overflow-wrap:anywhere]",
                folds && !open && "max-h-[4.75rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]",
              )}
            >
              <ReactMarkdown remarkPlugins={MARKDOWN_PLUGINS} components={MARKDOWN_COMPONENTS}>{activity.note}</ReactMarkdown>
            </div>
            {folds && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={noteId}
                onClick={onToggle}
                className="mt-1.5 inline-flex items-center gap-1 rounded-md text-body-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {open ? "접기" : "더 보기"}
                <span className="sr-only"> ({activity.title} 메모)</span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn("size-3.5 motion-safe:transition-transform", open && "rotate-180")}
                />
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
