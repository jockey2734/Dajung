"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, ExternalLink, Quote } from "lucide-react";
import { Monogram } from "@/components/hall/monogram";
import { SpecialBadge } from "@/components/hall/special-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { CATEGORY_LABELS, isExternal, cohortLabel } from "@/lib/hall-of-fame";
import type { Inductee } from "@/types/hall-of-fame";

// One person's story (2026-12-12). The shared Dialog closes on ESC, the close
// button or a click outside, and keeps keyboard focus inside while open.
// 한 사람의 이야기 (2026-12-12). 공용 Dialog가 ESC·닫기 버튼·바깥 클릭으로 닫고,
// 열려 있는 동안 키보드 초점을 안에 둔다.
// 2026-12-13 (운하): ‹ › and ←/→ walk through everyone without closing.
// 2026-12-13 (운하): ‹ ›와 ←/→로 닫지 않고 모두를 둘러본다.
export function InducteeDialog({
  inductee,
  position,
  onMove,
  onClose,
}: {
  inductee: Inductee | null;
  position: { index: number; total: number } | null;
  onMove: (step: -1 | 1) => void;
  onClose: () => void;
}) {
  const many = (position?.total ?? 0) > 1;
  return (
    <Dialog open={inductee !== null} onOpenChange={(open) => !open && onClose()}>
      {inductee && (
        <DialogContent
          onKeyDown={(event) => {
            if (!many || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === "ArrowLeft") onMove(-1);
            else if (event.key === "ArrowRight") onMove(1);
            else return;
            event.preventDefault();
          }}
          className="max-h-[85dvh] overflow-y-auto border border-[#E0B25B]/35 bg-[#241710] p-6 text-[#FFF5DA] ring-0 sm:max-w-lg [&_[data-slot=dialog-close]]:text-[#CDBBA0]">
          <div className="flex items-center gap-4">
            {/* A soft glow behind the seal carries the card's shine into the dialog,
                keyed by badge: platinum for the creator, gold for everyone else.
                도장 뒤 은은한 빛이 카드의 광채를 창 안으로 이어 준다. 배지 기준:
                제작자는 플래티넘, 나머지는 금빛. */}
            <div className="relative shrink-0">
              <span
                aria-hidden
                data-medallion-glow={inductee.badge === "creator" ? "platinum" : "gold"}
                className={
                  inductee.badge === "creator"
                    ? "pointer-events-none absolute -inset-5 rounded-full bg-[radial-gradient(circle,rgba(229,228,226,0.26),transparent_68%)] blur-md"
                    : "pointer-events-none absolute -inset-5 rounded-full bg-[radial-gradient(circle,rgba(224,178,91,0.30),transparent_68%)] blur-md"
                }
              />
              <Monogram
                letter={inductee.monogram}
                badge={inductee.badge ?? null}
                size="dialog"
                className="relative size-20 text-4xl"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle className="font-heading text-heading-2 font-bold text-[#FFF5DA]">
                {inductee.name}
              </DialogTitle>
              <DialogDescription className="text-[#F1CD86]">{inductee.title}</DialogDescription>
              <p className="flex flex-wrap items-center gap-2 text-caption text-[#CDBBA0]">
                {inductee.badge ? (
                  <>
                    {cohortLabel(inductee.cohort)}
                    <SpecialBadge badge={inductee.badge} />
                  </>
                ) : (
                  `${cohortLabel(inductee.cohort)} · ${CATEGORY_LABELS[inductee.category]}`
                )}
              </p>
            </div>
          </div>

          {inductee.achievements.length > 0 && (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {inductee.achievements.map((item) => (
                <li
                  key={item.label}
                  className="rounded-xl border border-[#E0B25B]/12 bg-white/[0.03] px-3 py-2"
                >
                  <p className="font-heading text-heading-3 font-bold text-[#F1CD86]">
                    {item.value}
                  </p>
                  <p className="text-caption text-[#CDBBA0]">{item.label}</p>
                </li>
              ))}
            </ul>
          )}

          {/* The story, or the card's line when no story is written yet (운하 2026-12-13).
              이야기, 아직 없으면 카드의 한 줄 소개 (운하 2026-12-13). */}
          <section
            aria-label="이야기"
            className="border-l-2 border-[#E0B25B]/70 py-1 pr-2 pl-4"
          >
            <p className="text-body-sm leading-relaxed whitespace-pre-line text-[#EADBC2]">
              {inductee.story || inductee.summary}
            </p>
          </section>

          {inductee.tributes.length > 0 && (
            <section aria-label="동료 한마디" className="flex flex-col gap-2">
              <h3 className="text-caption-bold tracking-widest text-[#CDBBA0]">동료 한마디</h3>
              {inductee.tributes.map((tribute) => (
                <figure
                  key={tribute.quote}
                  className="rounded-xl bg-[#FFF5DA]/5 px-4 py-3"
                >
                  <blockquote className="flex gap-2 text-body-sm text-[#FFF5DA]">
                    <Quote aria-hidden className="mt-0.5 size-4 shrink-0 text-[#E0B25B]" />
                    {tribute.quote}
                  </blockquote>
                  {tribute.by && (
                    <figcaption className="mt-1 text-right text-caption text-[#CDBBA0]">
                      — {tribute.by}
                    </figcaption>
                  )}
                </figure>
              ))}
            </section>
          )}

          {(inductee.links.length > 0 || many) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#E0B25B]/15 pt-4">
              {inductee.links.map((link) =>
                isExternal(link.href) ? (
                  <a
                    key={link.href}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-[#E0B25B]/40 px-3 py-1 text-caption text-[#F1CD86] hover:bg-[#E0B25B]/15"
                  >
                    {link.label}
                    <ExternalLink aria-hidden className="size-3" />
                  </a>
                ) : (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="rounded-full border border-[#E0B25B]/40 px-3 py-1 text-caption text-[#F1CD86] hover:bg-[#E0B25B]/15"
                  >
                    {link.label}
                  </Link>
                ),
              )}
            {many && position && (
              <div className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  aria-label="이전 사람"
                  onClick={() => onMove(-1)}
                  className="grid size-8 place-items-center rounded-full border border-[#E0B25B]/30 text-[#F1CD86] hover:bg-[#E0B25B]/15"
                >
                  <ChevronLeft aria-hidden className="size-4" />
                </button>
                <span className="min-w-10 text-center text-caption text-[#CDBBA0] tabular-nums">
                  {position.index + 1} / {position.total}
                </span>
                <button
                  type="button"
                  aria-label="다음 사람"
                  onClick={() => onMove(1)}
                  className="grid size-8 place-items-center rounded-full border border-[#E0B25B]/30 text-[#F1CD86] hover:bg-[#E0B25B]/15"
                >
                  <ChevronRight aria-hidden className="size-4" />
                </button>
              </div>
            )}
          </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
