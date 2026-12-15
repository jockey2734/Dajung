"use client";

import { useState } from "react";

import { cupFamily, dateLabel, LIQUOR_CLASS, oldestFirst, shortDate } from "@/lib/activities";
import { cn } from "@/lib/utils";
import type { Activity } from "@/types/activities";

const HINT = "찻잔을 누르면 그 기록으로 갑니다.";

// One small handleless cup. Filled with the first tea's liquor colour, or an empty
// rim when no tea was served.
// 손잡이 없는 작은 찻잔 하나. 처음 나온 차의 찻물 색으로 차 있고, 차가 없던 활동은
// 빈 테두리만.
export function TeaCup({ family, className }: { family: Activity["teas"][number]["family"] | null; className?: string }) {
  return (
    <svg viewBox="0 0 32 24" aria-hidden="true" className={cn("h-6 w-8", className)}>
      {family && (
        <path
          data-liquor={family}
          className={LIQUOR_CLASS[family]}
          fill="currentColor"
          d="M4.2 9 H27.8 L25.9 17 Q25 20.5 21 20.5 H11 Q7 20.5 6.1 17 Z"
        />
      )}
      <path
        className="stroke-mocha"
        fill="none"
        strokeWidth="1.5"
        strokeLinejoin="round"
        d="M3 5 H29 L26.4 17 Q25.4 21.5 21 21.5 H11 Q6.6 21.5 5.6 17 Z"
      />
    </svg>
  );
}

// The semester tea tray (운하 spec, 2026-12-15): one cup per activity, oldest on the
// left. Hover or focus names the cup in the line below; a press jumps to its record.
// 학기 찻판 (운하 설계, 2026-12-15): 활동마다 찻잔 하나, 오래된 것이 왼쪽. 마우스를
// 올리거나 초점을 두면 아래 줄에 이름이 나오고, 누르면 그 기록으로 간다.
export function CupRow({ activities, onPick }: { activities: Activity[]; onPick: (activity: Activity) => void }) {
  const [shown, setShown] = useState<Activity | null>(null);
  const cups = oldestFirst(activities);

  return (
    <div>
      <ol
        aria-label="학기 찻잔 줄"
        className="flex gap-1 overflow-x-auto pt-1 pb-2 [scrollbar-width:thin] max-sm:[mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)] max-sm:pr-10"
      >
        {cups.map((activity) => (
          <li key={activity.id} className="shrink-0">
            <button
              type="button"
              aria-label={`${dateLabel(activity.start_date, activity.end_date)} ${activity.title}`}
              onClick={() => onPick(activity)}
              onPointerEnter={() => setShown(activity)}
              onPointerLeave={() => setShown(null)}
              onFocus={() => setShown(activity)}
              onBlur={() => setShown(null)}
              className="group flex w-11 flex-col items-center gap-1 rounded-md py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <TeaCup
                family={cupFamily(activity)}
                className="motion-safe:transition-transform group-hover:-translate-y-0.5 group-focus-visible:-translate-y-0.5"
              />
              <span className="text-caption tabular-nums text-mocha">{shortDate(activity.start_date)}</span>
            </button>
          </li>
        ))}
      </ol>
      <p aria-hidden="true" className="min-h-5 truncate text-caption text-mocha">
        {shown ? `${dateLabel(shown.start_date, shown.end_date)} · ${shown.title}` : HINT}
      </p>
    </div>
  );
}
