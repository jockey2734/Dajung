"use client";

import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { EmptyState } from "@/components/shell/empty-state";
import { Button } from "@/components/ui/button";
import { parseReason } from "@/lib/feedback-reason";
import { formatRelativeTime } from "@/lib/relative-time";
import { ROLE_LABELS } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useAdminFeedback } from "@/lib/use-admin-feedback";
import type { FeedbackFilter, FeedbackItemOut } from "@/types/admin-feedback";

const ROUTE_LABELS: Record<string, string> = {
  knowledge_query: "지식",
  handover_query: "인수인계",
  unclear: "불분명",
  plain: "일반 답",
  web: "웹 검색",
  auto: "자동",
};

// Owner-only list of rated answers (2026-12-10): what testers liked or not, with the
// question, their reason and the sources, so the data behind a bad answer can be fixed.
// 운영자 전용 평가 목록 (2026-12-10): 테스터가 좋거나 싫다고 한 답을 질문·이유·근거와
// 함께 보여, 나쁜 답 뒤의 자료를 고칠 수 있게 한다.
export function FeedbackTab() {
  const [filter, setFilter] = useState<FeedbackFilter>("down");
  const { items, counts, loading, error, hasMore, loadMore } = useAdminFeedback(filter);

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
      <div role="group" aria-label="평가 거르기" className="flex gap-2">
        {filters.map((f) => (
          <Button
            key={f.value}
            size="sm"
            variant={filter === f.value ? "default" : "outline"}
            aria-pressed={filter === f.value}
            aria-label={`${f.label} ${f.count}`}
            onClick={() => setFilter(f.value)}
          >
            {f.icon ? <f.icon className="size-4" aria-hidden /> : f.label} {f.count}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {error}
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-md border border-card-border bg-canvas">
          <EmptyState title="아직 평가가 없습니다" hint="답에 👍·👎가 눌리면 여기에 모입니다." />
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <FeedbackCard key={item.id} item={item} />
        ))}
      </ul>
      {hasMore && (
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => void loadMore()}>
          {loading ? "불러오는 중…" : "더 보기"}
        </Button>
      )}
    </div>
  );
}

function FeedbackCard({ item }: { item: FeedbackItemOut }) {
  const [open, setOpen] = useState(false);
  const { picks, note } = parseReason(item.comment);
  const who = item.rater.nickname ?? item.rater.name;
  return (
    <li className="flex flex-col gap-2 rounded-md border border-card-border bg-canvas p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-taupe">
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
      <p className="font-medium text-ink">{item.question ?? "(질문을 찾을 수 없음)"}</p>
      {(picks.length > 0 || note) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-sm bg-semantic-error-soft px-2 py-1.5 text-body-sm text-ink">
          {picks.map((pick) => (
            <span key={pick} className="rounded-full border border-semantic-error/30 px-2 text-caption-bold text-semantic-error">
              {pick}
            </span>
          ))}
          {note && <span>{note}</span>}
        </div>
      )}
      <p className={cn("whitespace-pre-wrap text-body-sm text-mocha", !open && "line-clamp-3")}>
        {item.answer}
      </p>
      {open && item.sources.length > 0 && (
        <div className="text-caption text-taupe">
          <span className="font-medium">근거 자료: </span>
          {item.sources.join(" · ")}
        </div>
      )}
      {open && item.sources.length === 0 && <p className="text-caption text-taupe">근거 자료 없음</p>}
      <div>
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : "답 전체·근거 보기"}
        </Button>
      </div>
    </li>
  );
}
