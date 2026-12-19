"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ThumbsDown, ThumbsUp } from "lucide-react";
import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { CitationFeedbackView } from "@/components/admin/citation-feedback-view";
import { EmptyState } from "@/components/shell/empty-state";
import { Button } from "@/components/ui/button";
import { parseReason } from "@/lib/feedback-reason";
import {
  filesByName,
  isResolved,
  plainPreview,
  sourceRows,
  toCitations,
  type SourceRow,
} from "@/lib/feedback-view";
import { formatRelativeTime } from "@/lib/relative-time";
import { ROLE_LABELS } from "@/lib/roles";
import { ROUTE_LABELS } from "@/lib/route-labels";
import { cn } from "@/lib/utils";
import { useAdminFeedback } from "@/lib/use-admin-feedback";
import { useFiles } from "@/lib/use-files";
import type { FeedbackFilter, FeedbackItemOut } from "@/types/admin-feedback";
import type { FileEntry } from "@/types/files";

// Owner-only list of rated answers (2026-12-10): what testers liked or not, with the
// question, their reason and the sources, so the data behind a bad answer can be fixed.
// 2026-12-13 (운하 a·a·a): 👎 get a 미처리/반영 완료 mark, answers render as in chat,
// and each cited source links to where it is fixed.
// 운영자 전용 평가 목록 (2026-12-10): 테스터가 좋거나 싫다고 한 답을 질문·이유·근거와
// 함께 보여, 나쁜 답 뒤의 자료를 고칠 수 있게 한다. 2026-12-13 (운하 a·a·a): 👎에
// 미처리/반영 완료 표시, 답은 채팅처럼 그리고, 인용된 자료마다 고치는 곳으로 가는 링크.
export function FeedbackTab({ onUnresolvedChange }: { onUnresolvedChange?: (count: number) => void }) {
  const [view, setView] = useState<"answers" | "citations">("answers");
  const [filter, setFilter] = useState<FeedbackFilter>("down");
  const [openOnly, setOpenOnly] = useState(false);
  // Only 👎 can be 미처리, so the switch means nothing on the 👍 list.
  // 미처리는 👎뿐이라 👍 목록에서는 이 스위치가 뜻이 없다.
  const unresolvedOnly = openOnly && filter !== "up";
  const { items, counts, loading, error, hasMore, loadMore, setResolved } = useAdminFeedback(
    filter,
    unresolvedOnly,
  );
  const { files } = useFiles();
  const fileMap = useMemo(() => filesByName(files), [files]);

  useEffect(() => {
    if (counts.unresolved != null) onUnresolvedChange?.(counts.unresolved);
  }, [counts.unresolved, onUnresolvedChange]);

  // Icons, not emoji: a PC without an emoji font draws 👎 as an empty box.
  // 이모지 대신 아이콘: 이모지 글꼴이 없는 PC는 👎를 빈 네모로 그린다.
  const filters: { value: FeedbackFilter; label: string; icon?: typeof ThumbsDown; count: number }[] = [
    { value: "down", label: "싫어요", icon: ThumbsDown, count: counts.down },
    { value: "up", label: "좋아요", icon: ThumbsUp, count: counts.up },
    { value: "all", label: "전체", count: counts.up + counts.down },
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm text-taupe">
        다른 사람의 대화가 보이므로 운영자만 볼 수 있습니다. 자료를 고칠 때 참고하세요.
      </p>
      <div role="group" aria-label="피드백 종류" className="flex gap-2">
        <Button
          size="sm"
          variant={view === "answers" ? "default" : "outline"}
          aria-pressed={view === "answers"}
          onClick={() => setView("answers")}
        >
          답 평가
        </Button>
        <Button
          size="sm"
          variant={view === "citations" ? "default" : "outline"}
          aria-pressed={view === "citations"}
          onClick={() => setView("citations")}
        >
          근거 신고
        </Button>
      </div>
      {view === "citations" ? (
        <CitationFeedbackView files={fileMap} />
      ) : (
        <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="group" aria-label="평가 거르기" className="flex gap-2">
          {filters.map((f) => (
            <Button
              key={f.value}
              size="sm"
              variant={filter === f.value ? "default" : "outline"}
              aria-pressed={filter === f.value}
              aria-label={`${f.label} ${f.count}`}
              className="tabular-nums"
              onClick={() => setFilter(f.value)}
            >
              {f.icon ? <f.icon className="size-4" aria-hidden /> : f.label} {f.count}
            </Button>
          ))}
        </div>
        {filter !== "up" && counts.unresolved != null && (
          <label className="flex cursor-pointer items-center gap-2 text-body-sm text-mocha">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(event) => setOpenOnly(event.target.checked)}
              className="size-4 accent-primary"
            />
            미처리만 보기
            <span className="text-caption text-taupe tabular-nums">{counts.unresolved}개</span>
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {error}
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-xl border border-card-border bg-canvas">
          {unresolvedOnly ? (
            <EmptyState title="미처리 피드백이 없습니다" hint="싫어요를 받은 답을 모두 살펴봤습니다." />
          ) : (
            <EmptyState title="아직 평가가 없습니다" hint="답에 좋아요나 싫어요가 눌리면 여기에 모입니다." />
          )}
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <FeedbackCard key={item.id} item={item} files={fileMap} onResolve={setResolved} />
        ))}
      </ul>
      {hasMore && (
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => void loadMore()}>
          {loading ? "불러오는 중…" : "더 보기"}
        </Button>
      )}
        </>
      )}
    </div>
  );
}

function FeedbackCard({
  item,
  files,
  onResolve,
}: {
  item: FeedbackItemOut;
  files: Map<string, FileEntry>;
  onResolve: (id: string, resolved: boolean) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const { picks, note } = parseReason(item.comment);
  const who = item.rater.nickname ?? item.rater.name;
  const citations = toCitations(item.citations);
  return (
    <li className="flex flex-col gap-2.5 rounded-xl border border-card-border bg-canvas p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-taupe">
          {item.rating === -1 ? (
            <ThumbsDown aria-label="싫어요" className="size-4 text-semantic-error" />
          ) : (
            <ThumbsUp aria-label="좋아요" className="size-4 text-primary" />
          )}
          <span className="font-medium text-mocha">
            {who} · {ROLE_LABELS[item.rater.role] ?? item.rater.role}
          </span>
          <span>{formatRelativeTime(item.rated_at)}</span>
          {item.route && <span>· {ROUTE_LABELS[item.route] ?? item.route}</span>}
          {item.backend === "anthropic" && (
            <span className="rounded-full bg-primary-soft px-2 text-caption-bold text-primary">유료</span>
          )}
        </div>
        {item.rating === -1 && item.resolved_at !== undefined && <ResolveToggle item={item} onResolve={onResolve} />}
      </div>
      <p className="text-[15px] leading-snug font-semibold text-espresso">{item.question ?? "(질문을 찾을 수 없음)"}</p>
      {(picks.length > 0 || note) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-semantic-error/15 bg-semantic-error-soft px-2.5 py-1.5 text-body-sm text-ink">
          {picks.map((pick) => (
            <span
              key={pick}
              className="rounded-full border border-semantic-error/30 bg-canvas/60 px-2 text-caption-bold text-semantic-error"
            >
              {pick}
            </span>
          ))}
          {note && <span>{note}</span>}
        </div>
      )}
      {open ? (
        <div className="markdown-content text-body-sm text-ink">
          <AnswerMarkdown content={item.answer} citations={citations} />
        </div>
      ) : (
        <p className="line-clamp-2 text-body-sm text-taupe">{plainPreview(item.answer)}</p>
      )}
      {open && <SourcesBox rows={item.citations ? sourceRows(citations, files) : legacyRows(item.sources)} />}
      <div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-hairline bg-surface/60 px-3 text-caption text-mocha transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-ring"
        >
          {open ? "접기" : "답 전체·근거 보기"}
          <ChevronDown aria-hidden className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} />
        </button>
      </div>
    </li>
  );
}

// 미처리 ↔ ✓ 반영 완료, on 👎 cards only (운하 2026-12-13).
// 미처리 ↔ ✓ 반영 완료, 👎 카드에만 (운하 2026-12-13).
function ResolveToggle({
  item,
  onResolve,
}: {
  item: FeedbackItemOut;
  onResolve: (id: string, resolved: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const resolved = isResolved(item);
  async function toggle() {
    setBusy(true);
    setFailed(false);
    try {
      await onResolve(item.id, !resolved);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex shrink-0 flex-col items-end gap-0.5">
      <button
        type="button"
        aria-pressed={resolved}
        disabled={busy}
        title={resolved ? "누르면 다시 미처리로" : "자료를 고쳤으면 반영 완료로"}
        onClick={() => void toggle()}
        className={cn(
          "inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-caption-bold whitespace-nowrap transition-colors disabled:opacity-60",
          resolved
            ? "border-tea-green/30 bg-tea-green-soft text-tea-green hover:bg-tea-green-soft/70"
            : "border-amber-line bg-amber-soft text-amber-ink hover:bg-amber-soft-strong",
        )}
      >
        {resolved && <Check aria-hidden className="size-3.5" />}
        {resolved ? "반영 완료" : "미처리"}
      </button>
      {failed && (
        <span role="alert" className="text-caption text-semantic-error">
          바꾸지 못했습니다
        </span>
      )}
    </div>
  );
}

// Before the 2026-12-13 API: names only, still with a way to the file.
// 2026-12-13 API 이전: 이름만, 그래도 파일로 가는 길은 둔다.
function legacyRows(sources: string[]): SourceRow[] {
  return sourceRows(
    sources.map((name, index) => ({
      kind: "doc" as const,
      marker: index + 1,
      source_file: name,
      locator: "",
      category: "",
      semester: null,
      snippet: "",
    })),
    new Map(),
  ).map((row) => ({ ...row, label: "·" }));
}

function SourcesBox({ rows }: { rows: SourceRow[] }) {
  if (rows.length === 0) {
    return <p className="rounded-lg bg-surface/70 px-3 py-2 text-caption text-taupe">근거 자료 없음</p>;
  }
  return (
    <section aria-label="참조된 근거 자료" className="flex flex-col gap-1.5 rounded-lg border border-hairline-soft bg-surface/70 px-3 py-2.5">
      <p className="text-caption-bold text-taupe">참조된 근거 자료</p>
      <ul className="flex flex-col gap-1">
        {rows.map((row, index) => (
          <li key={`${row.label}-${row.name}-${index}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-body-sm">
            <span className="w-7 shrink-0 text-caption-bold text-mocha tabular-nums">{row.label}</span>
            <span className="min-w-0 break-all text-ink">{row.name}</span>
            {row.detail && <span className="text-caption text-taupe">{row.detail}</span>}
            {row.fix.external ? (
              <a
                href={row.fix.href}
                target="_blank"
                rel="noreferrer"
                className="ml-auto text-caption text-primary underline-offset-4 hover:underline"
              >
                {row.fix.text} →
              </a>
            ) : (
              <Link href={row.fix.href} className="ml-auto text-caption text-primary underline-offset-4 hover:underline">
                {row.fix.text} →
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
