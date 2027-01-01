"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { finalFileUrl } from "@/lib/use-minutes";
import type { MinutesOut } from "@/types/minutes";

const INDEX_LABELS = {
  pending: "답변 반영 중…",
  done: "답변에 반영됨",
  failed: "반영 실패",
} as const;

const day = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

function hint(doc: MinutesOut): string {
  if (!doc.finalized_at) return "확정하면 Word와 PDF로 받을 수 있고, 다정 AI가 답할 때도 찾아봐요.";
  if (doc.final_outdated) return "확정한 뒤에 고친 내용이 있어요. 확정을 누르면 Word, PDF, 다정 AI의 답에도 들어가요.";
  if (doc.index_status === "failed") return "다정 AI의 답에 넣지 못했어요. 확정을 한 번 더 눌러 주세요.";
  return "집행부 모두가 받을 수 있고, 다정 AI가 답할 때도 찾아봐요.";
}

// Confirming, and what came of it. The button always says 확정 (운하 2027-01-02).
// 확정과 그 결과. 버튼은 언제나 확정이다 (운하 2027-01-02).
export function FinalBar({
  doc,
  busy,
  disabled,
  error,
  onFinalize,
}: {
  doc: MinutesOut;
  busy: boolean;
  disabled: boolean;
  error: string | null;
  onFinalize: () => void;
}) {
  const needed = !doc.finalized_at || doc.final_outdated || doc.index_status === "failed";
  return (
    <section
      aria-label="확정"
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-card-border bg-canvas px-4 py-3"
    >
      <div className="min-w-0 flex-1 basis-64">
        {doc.finalized_at && (
          <p className="text-body-sm font-medium text-ink tabular-nums">
            {day(doc.finalized_at)} 확정
            {doc.index_status && <span role="status"> · {INDEX_LABELS[doc.index_status]}</span>}
          </p>
        )}
        <p className="text-body-sm text-mocha">{hint(doc)}</p>
        {error && (
          <p role="alert" className="text-body-sm text-semantic-error">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {doc.finalized_at &&
          (["docx", "pdf"] as const).map((format) => (
            // A plain link, as on 자료: the login stays in this window.
            // 자료에서처럼 보통 링크다. 로그인이 이 창에 남는다.
            <Button key={format} asChild variant="outline" size="sm" className="pointer-coarse:h-11">
              <a href={finalFileUrl(doc.id, format)} download>
                <Download aria-hidden />
                {format === "docx" ? "Word" : "PDF"}
              </a>
            </Button>
          ))}
        {needed && (
          <Button size="sm" className="pointer-coarse:h-11" disabled={disabled || busy} onClick={onFinalize}>
            {busy ? "확정하는 중…" : "확정"}
          </Button>
        )}
      </div>
    </section>
  );
}
