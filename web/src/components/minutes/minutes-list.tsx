"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, ScrollText } from "lucide-react";
import { NewMinutesDialog } from "@/components/minutes/new-minutes-dialog";
import { StatusBadge } from "@/components/minutes/status-badge";
import { EmptyState } from "@/components/shell/empty-state";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { dayLabel, groupBySemester, listTitle } from "@/lib/minutes";
import { getRoster, listMinutes } from "@/lib/use-minutes";
import type { MinutesListItem } from "@/types/minutes";

// Every meeting, by semester, newest first (plan §5.2).
// 회의 전부를 학기별로, 최신이 위 (기획안 §5.2).
export function MinutesList() {
  const [items, setItems] = useState<MinutesListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // null until the roster answers; a failure keeps it null and the api still decides.
  // 명단이 답할 때까지 null. 실패해도 null로 두고 판단은 api가 한다.
  const [onRoster, setOnRoster] = useState<boolean | null>(null);

  useEffect(() => {
    let ignore = false;
    listMinutes()
      .then((list) => {
        if (!ignore) setItems(list);
      })
      .catch((e: unknown) => {
        if (!ignore) setError(e instanceof Error ? e.message : "회의록 목록을 불러오지 못했습니다.");
      });
    return () => {
      ignore = true;
    };
  }, [attempt]);

  useEffect(() => {
    getRoster()
      .then((roster) => setOnRoster(roster.on_roster))
      .catch(() => undefined);
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-3 sm:p-6">
      <PageHeader icon={ScrollText} title="회의록" count={items?.length} action={<NewMinutesDialog />}>
        {/* No promise of AI here yet: the draft step comes in the next PR.
            아직 AI를 내세우지 않는다. 초안 단계는 다음 PR에서 온다. */}
        <p>집행부 회의를 양식대로 적고, 할 일을 함께 챙겨요.</p>
      </PageHeader>

      {onRoster === false && (
        <p className="rounded-lg border border-card-border bg-canvas px-4 py-3 text-body-sm text-mocha">
          이번 학기 명단에 이 계정이 연결되지 않아서, 이번 학기 회의록은 새로 쓸 수 없고 메모도 보이지 않아요.
          운영자에게 알려 주세요.
        </p>
      )}

      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-body-sm text-semantic-error">{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          >
            다시 불러오기
          </Button>
        </div>
      ) : items === null ? (
        <p className="text-body-sm text-mocha">불러오는 중…</p>
      ) : items.length === 0 ? (
        <EmptyState title="아직 회의록이 없어요" hint="첫 회의록을 써 보세요." />
      ) : (
        groupBySemester(items).map(([semester, rows]) => (
          <section key={semester} aria-labelledby={`semester-${semester}`} className="flex flex-col gap-2">
            <h2 id={`semester-${semester}`} className="text-heading-4 font-bold text-ink">
              {semester}학기
            </h2>
            <ul className="divide-y divide-hairline overflow-hidden rounded-lg border border-card-border bg-canvas">
              {rows.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/minutes/${item.id}`}
                    className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                  >
                    <span className="w-20 shrink-0 text-body-sm text-mocha tabular-nums">
                      {dayLabel(item.meeting_date)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
                      <span className="flex min-w-0 items-center gap-2 sm:flex-1">
                        <span className="truncate text-body-sm font-medium text-ink">{listTitle(item)}</span>
                        <StatusBadge status={item.status} />
                      </span>
                      <span className="flex gap-4 text-caption text-mocha tabular-nums">
                        <span className="sm:w-14">출석 {item.attendee_count}</span>
                        <span className="sm:w-20">
                          할 일 {item.todo_total > 0 ? `${item.todo_done}/${item.todo_total}` : "없음"}
                        </span>
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-taupe" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
