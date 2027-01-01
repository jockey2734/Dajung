"use client";

import { useRef, useState } from "react";
import { HoverCard as HoverCardPrimitive } from "radix-ui";
import { Flag } from "lucide-react";
import { SourceOriginalLink } from "@/components/chat/source-original-link";
import type { DocCitation } from "@/lib/chat-types";
import { citationMeta, tidySnippet } from "@/lib/citation-text";
import { cn } from "@/lib/utils";

// DESIGN.md citation-badge token: surface bg, mocha text, micro type, xs
// rounded, hairline border. Hover card shows source_file/locator/snippet
// (webapp-spec S4). Doc citations only — web sources render as a link list
// in message-list.tsx (webapp-spec S27).
export function CitationBadge({
  citation,
  markedWrong = false,
  onMarkWrong,
}: {
  citation: DocCitation;
  markedWrong?: boolean;
  onMarkWrong?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const meta = citationMeta(citation.category, citation.locator, citation.semester);
  const snippet = tidySnippet(citation.snippet ?? "", citation.source_file);
  return (
    <HoverCardPrimitive.Root openDelay={150} open={open} onOpenChange={setOpen}>
      <HoverCardPrimitive.Trigger asChild>
        <button
          type="button"
          // A hover card ignores touch (its trigger cancels touchstart), so a tap opens it
          // here; a tap elsewhere closes it.
          // 호버 카드는 터치를 무시하므로(트리거가 touchstart를 취소) 탭으로 여기서 연다.
          // 다른 곳을 탭하면 닫힌다.
          onPointerDown={(event) => {
            if (event.pointerType !== "mouse") setOpen(true);
          }}
          // A tap also focuses the badge (Android), so tapping 안 맞아요 moves focus into
          // the card, and the hover card closes on that blur. Keep it open when focus goes
          // into its own card; any other blur still closes it.
          // 탭은 배지에 초점도 준다(안드로이드). 그래서 안 맞아요를 누르면 초점이 카드 안으로
          // 옮겨 가고, 호버 카드는 그 blur에 닫힌다. 초점이 자기 카드 안으로 가면 열어 두고,
          // 다른 blur는 그대로 닫는다.
          onBlur={(event) => {
            if (cardRef.current?.contains(event.relatedTarget)) event.preventDefault();
          }}
          data-cite=""
          // A small superscript pill (2026-12-13); a badge right after another sits
          // close, so [1][2][3] read as one group.
          // 작은 위첨자 알약 (2026-12-13). 바로 뒤에 붙은 배지는 촘촘히 붙어
          // [1][2][3]이 한 묶음으로 읽힌다.
          className="ml-0.5 inline-flex h-4 items-center rounded-full bg-primary-soft px-1.5 align-super text-[11px] leading-none font-medium text-mocha transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-primary data-[state=open]:text-primary-foreground [[data-cite]+&]:ml-px"
        >
          [{citation.marker}]
        </button>
      </HoverCardPrimitive.Trigger>
      <HoverCardPrimitive.Portal>
        <HoverCardPrimitive.Content
          ref={cardRef}
          side="top"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 w-72 rounded-md border border-hairline bg-canvas p-3 text-body-sm text-ink shadow-md"
        >
          <p className="font-medium">{citation.source_file}</p>
          {meta && <p className="text-micro text-taupe">{meta}</p>}
          {snippet && <p className="mt-2 text-body-sm text-mocha">{snippet}</p>}
          {/* 원본 받기 arrives a moment after the card opens; last in the row, it never
              moves 안 맞아요 from under the finger.
              원본 받기는 카드가 열리고 조금 뒤에 나타난다. 줄 끝에 두어 누르려던
              안 맞아요가 손가락 아래에서 움직이지 않는다. */}
          <div className="mt-2 flex min-h-7 flex-wrap items-center gap-1.5 empty:hidden">
            {onMarkWrong && (
              <button
                type="button"
                aria-pressed={markedWrong}
                onClick={onMarkWrong}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  markedWrong
                    ? "border-semantic-error/30 bg-semantic-error-soft text-semantic-error"
                    : "border-hairline-strong text-mocha hover:bg-muted hover:text-ink",
                )}
              >
                <Flag aria-hidden className="size-3.5" />
                {markedWrong ? "안 맞아요 표시함" : "안 맞아요"}
              </button>
            )}
            <SourceOriginalLink sourceFile={citation.source_file} />
          </div>
        </HoverCardPrimitive.Content>
      </HoverCardPrimitive.Portal>
    </HoverCardPrimitive.Root>
  );
}
