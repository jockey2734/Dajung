"use client";

import { useState } from "react";
import { HoverCard as HoverCardPrimitive } from "radix-ui";
import type { DocCitation } from "@/lib/chat-types";

// DESIGN.md citation-badge token: surface bg, mocha text, micro type, xs
// rounded, hairline border. Hover card shows source_file/locator/snippet
// (webapp-spec S4). Doc citations only — web sources render as a link list
// in message-list.tsx (webapp-spec S27).
export function CitationBadge({ citation }: { citation: DocCitation }) {
  const [open, setOpen] = useState(false);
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
          className="mx-0.5 inline-flex items-center rounded-xs border border-hairline bg-surface px-1.5 py-px align-super text-micro text-mocha"
        >
          [{citation.marker}]
        </button>
      </HoverCardPrimitive.Trigger>
      <HoverCardPrimitive.Portal>
        <HoverCardPrimitive.Content
          side="top"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 w-72 rounded-md border border-hairline bg-canvas p-3 text-body-sm text-ink shadow-md"
        >
          <p className="font-medium">{citation.source_file}</p>
          <p className="text-micro text-taupe">
            {citation.category} · {citation.locator}
            {citation.semester ? ` · ${citation.semester}` : ""}
          </p>
          <p className="mt-2 text-body-sm text-mocha">{citation.snippet}</p>
        </HoverCardPrimitive.Content>
      </HoverCardPrimitive.Portal>
    </HoverCardPrimitive.Root>
  );
}
