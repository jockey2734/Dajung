"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Flag } from "lucide-react";

import { EmptyState } from "@/components/shell/empty-state";
import { useAdminEscalate } from "@/lib/admin-escalate";
import { readableLocator } from "@/lib/citation-text";
import { fixLink, plainPreview } from "@/lib/feedback-view";
import { formatRelativeTime } from "@/lib/relative-time";
import { ROLE_LABELS } from "@/lib/roles";
import type { CitationFeedbackEntryOut, CitationFeedbackListOut } from "@/types/admin-feedback";
import type { FileEntry } from "@/types/files";

// Owner-only “안 맞아요” marks on document citations, grouped by source file
// (운하 결정 2026-12-19). Most-marked file first; each entry keeps the citation
// text and answer context so the source can be fixed directly.
// 운영자 전용 문서 인용 “안 맞아요” 표시, 자료 파일별 묶음 (운하 결정 2026-12-19).
// 신고가 많은 자료가 먼저. 각 줄에 인용 글과 답 맥락을 두어 자료를 바로 고칠 수 있다.
export function CitationFeedbackView({ files }: { files: Map<string, FileEntry> }) {
  const escalate = useAdminEscalate();
  const [data, setData] = useState<CitationFeedbackListOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/admin/feedback/citations");
        if (!res.ok) await escalate(res);
        const body = (await res.json()) as CitationFeedbackListOut;
        if (!cancelled) {
          setData(body);
          setError(null);
        }
      } catch {
        if (!cancelled) setError("근거 신고를 불러오지 못했습니다.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [escalate]);

  if (loading) return <p className="text-body-sm text-taupe">불러오는 중…</p>;
  if (error) {
    return (
      <p role="alert" className="text-body-sm text-semantic-error">
        {error}
      </p>
    );
  }
  if (!data || data.total === 0) {
    return (
      <div className="rounded-xl border border-card-border bg-canvas">
        <EmptyState
          title="아직 표시된 근거가 없습니다"
          hint="답의 근거 카드에서 '안 맞아요'를 누르면 자료별로 여기에 모입니다."
        />
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {data.groups.map((group) => {
        const fix = fixLink(group.source_file, files);
        return (
          <li
            key={group.source_file}
            className="flex flex-col gap-2 rounded-xl border border-card-border bg-canvas p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Flag aria-hidden className="size-4 shrink-0 text-semantic-error" />
                <h3 className="min-w-0 break-all text-body font-semibold text-espresso">
                  {group.source_file}
                </h3>
                <span className="shrink-0 rounded-full bg-semantic-error-soft px-2 text-caption-bold text-semantic-error tabular-nums">
                  {group.count}건
                </span>
              </div>
              <Link
                href={fix.href}
                className="shrink-0 text-caption text-primary underline-offset-4 hover:underline"
              >
                {fix.text} →
              </Link>
            </div>
            <ul className="divide-y divide-hairline-soft">
              {group.entries.map((entry) => (
                <EntryRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

function EntryRow({ entry }: { entry: CitationFeedbackEntryOut }) {
  const who = entry.rater.nickname ?? entry.rater.name;
  const where = readableLocator(entry.locator);
  return (
    <li className="flex flex-col gap-1 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-taupe">
        <span className="rounded-full bg-primary-soft px-1.5 font-medium text-mocha tabular-nums">
          [{entry.marker}]
        </span>
        {where && <span>{where}</span>}
        <span className="font-medium text-mocha">
          {who} · {ROLE_LABELS[entry.rater.role] ?? entry.rater.role}
        </span>
        <span>{formatRelativeTime(entry.marked_at)}</span>
      </div>
      <p className="text-[15px] leading-snug font-semibold text-espresso">
        {entry.question ?? "(질문을 찾을 수 없음)"}
      </p>
      {entry.snippet && (
        <blockquote className="rounded-md border-l-2 border-semantic-error/30 bg-semantic-error-soft/40 px-2.5 py-1.5 text-body-sm text-ink">
          {entry.snippet}
        </blockquote>
      )}
      <p className="line-clamp-2 text-body-sm text-taupe">{plainPreview(entry.answer)}</p>
    </li>
  );
}
