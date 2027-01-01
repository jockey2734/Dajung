"use client";

import { useRef, useState } from "react";
import { HoverCard as HoverCardPrimitive } from "radix-ui";
import { FileText, Flag } from "lucide-react";
import { SourceOriginalLink } from "@/components/chat/source-original-link";
import type { Citation, CitationFeedbackControls, DocCitation } from "@/lib/chat-types";
import { citationMeta, tidySnippet } from "@/lib/citation-text";
import { cn } from "@/lib/utils";

// One chip per cited file under an answer, its [n] markers first (운하 2026-12-15,
// one chip per file, not per number): "[1][3] 시음 메모.docx". A chip opens the same
// card as the inline [n] — file, where, and the quoted part for each marker — since
// members cannot open the 자료 page.
// 답 아래 인용한 파일마다 칩 하나, 앞에 [n] 번호 (운하 2026-12-15, 번호마다가 아니라
// 파일마다): "[1][3] 시음 메모.docx". 칩은 인라인 [n]과 같은 카드(파일, 위치, 번호별
// 인용 부분)를 연다. 일반 부원은 자료 페이지를 열 수 없기 때문이다.

export type SourceGroup = { file: string; citations: DocCitation[] };

// Doc citations grouped by file, in the order the answer first cites them.
// doc 인용을 파일별로 묶는다. 답이 처음 인용한 순서대로.
export function groupSources(citations: Citation[]): SourceGroup[] {
  const groups = new Map<string, DocCitation[]>();
  for (const citation of citations) {
    if (citation.kind === "web") continue;
    const list = groups.get(citation.source_file) ?? [];
    list.push(citation);
    groups.set(citation.source_file, list);
  }
  return [...groups].map(([file, list]) => ({
    file,
    citations: [...list].sort((a, b) => a.marker - b.marker),
  }));
}

export function SourceChips({
  citations,
  citationFeedback,
}: {
  citations: Citation[];
  citationFeedback?: CitationFeedbackControls;
}) {
  const groups = groupSources(citations);
  if (groups.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-micro text-taupe">출처</p>
      <ul className="flex flex-wrap gap-1.5">
        {groups.map((group) => (
          <li key={group.file} className="min-w-0">
            <SourceChip group={group} citationFeedback={citationFeedback} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function SourceChip({
  group,
  citationFeedback,
}: {
  group: SourceGroup;
  citationFeedback?: CitationFeedbackControls;
}) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const markers = group.citations.map((citation) => `[${citation.marker}]`).join("");
  return (
    <HoverCardPrimitive.Root openDelay={150} open={open} onOpenChange={setOpen}>
      <HoverCardPrimitive.Trigger asChild>
        <button
          type="button"
          data-source-chip=""
          aria-label={`출처 ${markers} ${group.file}`}
          // A tap opens it too: hover cards ignore touch (same as CitationBadge).
          // 탭으로도 연다. 호버 카드는 터치를 무시한다 (CitationBadge와 같음).
          onPointerDown={(event) => {
            if (event.pointerType !== "mouse") setOpen(true);
          }}
          onClick={() => setOpen(true)}
          // Focus moving from the chip into its own card (a tap on 안 맞아요) keeps the
          // card open, same as CitationBadge.
          // 칩에서 자기 카드 안으로 옮겨 가는 초점(안 맞아요 탭)은 카드를 열어 둔다
          // (CitationBadge와 같음).
          onBlur={(event) => {
            if (cardRef.current?.contains(event.relatedTarget)) event.preventDefault();
          }}
          className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-hairline bg-canvas px-2.5 text-caption text-mocha transition-colors hover:border-hairline-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:border-primary data-[state=open]:text-ink"
        >
          <span className="shrink-0 text-[11px] font-medium text-taupe tabular-nums">{markers}</span>
          <FileText aria-hidden className="size-3.5 shrink-0 text-taupe" />
          <span className="truncate">{group.file}</span>
        </button>
      </HoverCardPrimitive.Trigger>
      <HoverCardPrimitive.Portal>
        <HoverCardPrimitive.Content
          ref={cardRef}
          side="top"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 flex w-80 flex-col gap-2.5 rounded-md border border-hairline bg-canvas p-3 text-body-sm text-ink shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 font-medium break-all">{group.file}</p>
            <SourceOriginalLink sourceFile={group.file} className="-mt-0.5" />
          </div>
          {group.citations.map((citation) => {
            const meta = citationMeta(citation.category, citation.locator, citation.semester);
            const snippet = tidySnippet(citation.snippet ?? "", citation.source_file);
            return (
              <div key={citation.marker} className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-micro text-taupe">
                    [{citation.marker}]{meta ? ` · ${meta}` : ""}
                  </p>
                  {citationFeedback && (
                    <button
                      type="button"
                      aria-pressed={citationFeedback.marked.includes(citation.marker)}
                      onClick={() => citationFeedback.onToggle(citation.marker)}
                      className={cn(
                        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        citationFeedback.marked.includes(citation.marker)
                          ? "border-semantic-error/30 bg-semantic-error-soft text-semantic-error"
                          : "border-hairline-strong text-mocha hover:bg-muted hover:text-ink",
                      )}
                    >
                      <Flag aria-hidden className="size-3" />
                      {citationFeedback.marked.includes(citation.marker)
                        ? "안 맞아요 표시함"
                        : "안 맞아요"}
                    </button>
                  )}
                </div>
                {snippet && <p className="text-body-sm text-mocha">{snippet}</p>}
              </div>
            );
          })}
        </HoverCardPrimitive.Content>
      </HoverCardPrimitive.Portal>
    </HoverCardPrimitive.Root>
  );
}
