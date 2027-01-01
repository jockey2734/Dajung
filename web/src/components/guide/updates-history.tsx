import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import {
  CURRENT_RELEASE,
  KIND_LABELS,
  RELEASES,
  type Release,
  type UpdateKind,
  formatPeriodEnd,
  formatReleaseDate,
  isLaunched,
  visibleItems,
} from "@/lib/updates";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/admin";

// The full service history (운하 brief, 2026-12-18): releases since the public launch open,
// the pre-launch milestones folded below. Same ruled handbook look as 이용 안내. One card is
// one bundle, shown with its version and the days it covers (운하 2027-01-02).
// 전체 서비스 기록 (운하 브리프, 2026-12-18): 공개 출시 이후는 펼쳐 두고, 출시 전 단계는 아래에
// 접어 둔다. 이용 안내와 같은 줄 그은 안내서 모양. 카드 하나가 묶음 하나이고, 버전과 그 묶음의
// 기간을 함께 보인다 (운하 2027-01-02).
export function UpdatesHistory({ role }: { role: Role | null }) {
  const launched = RELEASES.filter(isLaunched);
  const before = RELEASES.filter((release) => !isLaunched(release));
  const first = before.at(-1);
  const last = before[0];
  const firstDay = first ? (first.since ?? first.date) : "";

  return (
    <div className="flex w-full max-w-3xl flex-col">
      <Link
        href="/guide"
        className="mb-4 inline-flex items-center gap-1 self-start rounded text-body-sm text-mocha hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <ChevronLeft aria-hidden className="size-4" />
        이용 안내
      </Link>

      <header className="flex flex-col gap-2 pb-8">
        <h1 className="font-heading text-[2rem] leading-tight font-bold text-ink">업데이트 기록</h1>
        <p className="text-body text-mocha">
          다정 AI가 바뀌어 온 과정을 버전별로 모았어요. 지금은{" "}
          <span className="font-semibold text-ink tabular-nums">{CURRENT_RELEASE.version}</span> 버전이에요.
        </p>
        <p className="text-body-sm text-taupe text-pretty">
          버전 앞자리는 단계를 뜻해요(0은 출시 전, 1은 공개 출시 이후). 가운데 자리는 큰 새 기능이 나올 때
          오르고, 끝자리는 그 뒤에 더하거나 다듬은 날마다 올라요.
        </p>
      </header>

      <section aria-labelledby="updates-launched" className="flex flex-col">
        <h2 id="updates-launched" className="pb-2 text-heading-4 font-semibold text-ink">
          공개 출시 이후
        </h2>
        <ReleaseList releases={launched} role={role} />
      </section>

      {before.length > 0 && first && last && (
        <details data-updates-before="" className="group mt-8 border-t border-hairline pt-6">
          <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3 rounded text-heading-4 transition-colors hover:text-primary font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <span>출시 전</span>
            <span className="text-body-sm font-normal text-taupe">
              <span className="tabular-nums">
                {first.version}–{last.version} · {formatReleaseDate(firstDay)}–
                {formatPeriodEnd(firstDay, last.date)}
              </span>
              <span className="ml-2 text-primary group-open:hidden">펼치기</span>
              <span className="ml-2 hidden text-primary group-open:inline">접기</span>
            </span>
          </summary>
          <p className="pt-2 text-body-sm text-taupe">출시 전 기록은 큰 단계만 묶었어요.</p>
          <ReleaseList releases={before} role={role} />
        </details>
      )}
    </div>
  );
}

function ReleaseList({ releases, role }: { releases: Release[]; role: Role | null }) {
  return (
    <ol className="flex flex-col">
      {releases.map((release) => (
        <ReleaseRow key={release.version} release={release} role={role} />
      ))}
    </ol>
  );
}

function ReleaseRow({ release, role }: { release: Release; role: Role | null }) {
  const items = visibleItems(release, role);
  return (
    <li
      data-release={release.version}
      className="grid grid-cols-1 gap-x-6 gap-y-2 border-t border-hairline py-5 sm:grid-cols-[7.5rem_minmax(0,1fr)]"
    >
      <p className="flex items-baseline gap-3 sm:flex-col sm:gap-0.5">
        <span className="font-heading text-heading-3 leading-none font-bold text-primary tabular-nums">
          {release.version}
        </span>
        <span data-release-period="" className="text-caption whitespace-nowrap text-taupe tabular-nums">
          {release.since && release.since !== release.date ? (
            <>
              <time dateTime={release.since}>{formatReleaseDate(release.since)}</time>–
              <time dateTime={release.date}>{formatPeriodEnd(release.since, release.date)}</time>
            </>
          ) : (
            <time dateTime={release.date}>{formatReleaseDate(release.date)}</time>
          )}
        </span>
      </p>
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className="text-body font-semibold text-ink text-balance">{release.title}</h3>
        {items.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {items.map((item) => (
              <li key={item.text} className="flex items-start gap-2 text-body-sm text-mocha text-pretty">
                <KindTag kind={item.kind} />
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-sm text-taupe">이 계정에서는 볼 수 없는 부분만 바뀌었어요.</p>
        )}
      </div>
    </li>
  );
}

function KindTag({ kind }: { kind: UpdateKind }) {
  return (
    <span
      data-kind={kind}
      className={cn(
        "mt-px shrink-0 rounded-full px-2 py-0.5 text-micro font-semibold whitespace-nowrap",
        kind === "new" ? "bg-primary-soft text-primary" : "border border-hairline text-mocha",
      )}
    >
      {KIND_LABELS[kind]}
    </span>
  );
}
