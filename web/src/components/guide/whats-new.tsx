import Link from "next/link";
import { ChevronRight, Sparkles } from "lucide-react";

import {
  CURRENT_RELEASE,
  formatReleaseDate,
  latestReleases,
  visibleItems,
} from "@/lib/updates";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/admin";

// 새로 생긴 것: the newest card this role can read, at the top of 이용 안내, with a link to
// the full history (운하 brief, 2026-12-18; one card since 운하 2027-01-02, when a card
// became a whole bundle). The row is version, latest date, title and the first line this
// role can read.
// 새로 생긴 것: 이 역할이 읽을 수 있는 최신 카드를 이용 안내 맨 위에 두고 전체 기록으로 잇는다
// (운하 브리프, 2026-12-18; 카드 하나가 묶음 전체가 된 운하 2027-01-02부터 카드 하나). 줄에는
// 버전·최근 날짜·제목과 이 역할이 읽을 첫 줄.
export function WhatsNew({
  role,
  id,
  className,
}: {
  role: Role | null;
  id: string;
  className?: string;
}) {
  const releases = latestReleases(role);
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby="guide-whats-new"
      data-guide-whats-new=""
      className={cn("flex flex-col gap-4 outline-none", className)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="guide-whats-new" className="flex items-center gap-2.5 text-heading-4 font-semibold text-ink">
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
            <Sparkles className="size-4" />
          </span>
          새로 생긴 것
        </h2>
        <p className="text-caption text-taupe">
          지금 버전 <span className="font-semibold text-mocha tabular-nums">{CURRENT_RELEASE.version}</span>
        </p>
      </div>

      <ol className="flex flex-col divide-y divide-hairline">
        {releases.map((release) => {
          const first = visibleItems(release, role)[0];
          return (
            <li key={release.version} data-whats-new-row={release.version} className="flex gap-4 py-3 first:pt-0">
              <p className="flex w-20 shrink-0 flex-col">
                <span className="font-heading text-heading-4 leading-tight font-bold text-primary tabular-nums">
                  {release.version}
                </span>
                <time dateTime={release.date} className="text-micro text-taupe tabular-nums">
                  {formatReleaseDate(release.date)}
                </time>
              </p>
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-body-sm font-semibold text-ink">{release.title}</p>
                {first && <p className="text-body-sm text-mocha text-pretty">{first.text}</p>}
              </div>
            </li>
          );
        })}
      </ol>

      <Link
        href="/guide/updates"
        className="inline-flex items-center gap-1 self-start rounded text-body-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        업데이트 기록 전체 보기
        <ChevronRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}
