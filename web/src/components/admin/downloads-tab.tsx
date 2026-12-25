"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KIND_LABELS, filterLog, groupByDay, kstTime } from "@/lib/downloads-view";
import { LOG_LIMIT, useDownloadLog } from "@/lib/use-admin-downloads";
import { cn } from "@/lib/utils";
import type { DownloadKind, DownloadLogEntry } from "@/types/admin";

// 관리 → 내려받기 기록 (ADR-042, 운하 2026-12-25 "3a"): who downloaded which original or shared
// file and when, by Korean day, for the owner and 회장 — what the privacy notice promises.
// 관리 → 내려받기 기록 (ADR-042, 운하 2026-12-25 "3a"): 누가 어떤 원본이나 공유 파일을 언제
// 받았는지 한국 날짜별로. owner와 회장만 본다 — 개인정보 안내에 적은 그대로.
export function DownloadsTab() {
  const { entries, loading, error, refresh } = useDownloadLog();
  const [query, setQuery] = useState("");
  const shown = useMemo(() => filterLog(entries, query), [entries, query]);
  const days = useMemo(() => groupByDay(shown), [shown]);
  const searching = query.trim() !== "";

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body-sm text-mocha">
        집행부 이상이 자료 원본이나 공유 파일을 내려받으면 누가·무엇을·언제 받았는지 여기에 남습니다. 이
        기록은 운영자와 회장만 봅니다.
      </p>

      {entries.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative w-full sm:w-72">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-taupe"
            />
            <Input
              type="search"
              name="download-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="사람이나 파일 이름으로 찾기"
              placeholder="사람이나 파일 이름으로 찾기…"
              autoComplete="off"
              spellCheck={false}
              className="pl-8"
            />
          </div>
          <p aria-live="polite" className="text-caption text-taupe tabular-nums">
            {searching ? `${shown.length}건 / 전체 ${entries.length}건` : `${entries.length}건`}
          </p>
        </div>
      )}

      {loading && entries.length === 0 ? (
        <p role="status" className="rounded-xl border border-hairline bg-canvas p-8 text-center text-body-sm text-taupe">
          불러오는 중…
        </p>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-semantic-error/20 bg-semantic-error-soft p-3 text-body-sm text-semantic-error"
        >
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" onClick={() => void refresh()}>
            다시 시도
          </Button>
        </div>
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-hairline bg-canvas p-8 text-center text-body text-taupe">
          아직 내려받은 기록이 없습니다.
        </p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-hairline bg-canvas p-8 text-center text-body text-taupe">
          찾는 기록이 없습니다.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {days.map((day) => (
            <section key={day.key} aria-labelledby={`log-day-${day.key}`} className="flex flex-col gap-1.5">
              <h2 id={`log-day-${day.key}`} className="text-caption-bold text-taupe">
                {day.label}
              </h2>
              <ul className="flex flex-col overflow-hidden rounded-xl border border-card-border bg-canvas">
                {day.entries.map((entry) => (
                  <LogRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </section>
          ))}
          {entries.length >= LOG_LIMIT && (
            <p className="text-caption text-taupe">
              최근 {LOG_LIMIT}건까지 보입니다. 더 오래된 기록도 서버에는 남아 있습니다.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// No role badge: the api gives today's role, and an ended 집행부 term turns the account into
// 일반 부원, which would read as a member downloading. Hover the name for the email.
// 역할 배지는 없다: api는 지금 역할을 주고, 집행부 임기가 끝나면 일반 부원 계정이 되어
// 부원이 받은 것처럼 읽힌다. 이름에 마우스를 올리면 이메일이 보인다.
function LogRow({ entry }: { entry: DownloadLogEntry }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-b border-hairline-soft px-4 py-2.5 last:border-b-0 md:grid-cols-[3rem_minmax(0,12rem)_minmax(0,1fr)]">
      <time dateTime={entry.created_at} className="text-body-sm text-taupe tabular-nums">
        {kstTime(entry.created_at)}
      </time>
      <span title={entry.user_email} className="truncate text-body-sm text-ink">
        {entry.user_name}
      </span>
      <span className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
        <KindBadge kind={entry.kind} />
        <span className="min-w-0 text-body-sm wrap-anywhere text-ink">{entry.file_name}</span>
      </span>
    </li>
  );
}

function KindBadge({ kind }: { kind: DownloadKind }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-caption whitespace-nowrap",
        kind === "shared" ? "bg-primary-soft text-ink" : "border border-hairline bg-surface text-mocha",
      )}
    >
      {KIND_LABELS[kind] ?? kind}
    </span>
  );
}
