"use client";

import Link from "next/link";
import { ExternalLink, Quote } from "lucide-react";
import { Monogram } from "@/components/hall/inductee-card";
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
export function InducteeDialog({
  inductee,
  onClose,
}: {
  inductee: Inductee | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={inductee !== null} onOpenChange={(open) => !open && onClose()}>
      {inductee && (
        <DialogContent className="max-h-[85dvh] overflow-y-auto border border-[#E0B25B]/35 bg-[#241710] p-6 text-[#FFF5DA] ring-0 sm:max-w-lg [&_[data-slot=dialog-close]]:text-[#CDBBA0]">
          <div className="flex items-center gap-4">
            <Monogram letter={inductee.monogram} className="size-20 shrink-0 text-4xl" />
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle className="font-heading text-heading-2 font-bold text-[#FFF5DA]">
                {inductee.name}
              </DialogTitle>
              <DialogDescription className="text-[#F1CD86]">{inductee.title}</DialogDescription>
              <p className="text-caption text-[#CDBBA0]">
                {cohortLabel(inductee.cohort)} · {CATEGORY_LABELS[inductee.category]}
              </p>
            </div>
          </div>

          {inductee.story && (
            <p className="text-body whitespace-pre-line text-[#EADBC2]">{inductee.story}</p>
          )}

          {inductee.achievements.length > 0 && (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {inductee.achievements.map((item) => (
                <li
                  key={item.label}
                  className="rounded-xl border border-[#E0B25B]/25 bg-[#E0B25B]/8 px-3 py-2"
                >
                  <p className="font-heading text-heading-3 font-bold text-[#F1CD86]">
                    {item.value}
                  </p>
                  <p className="text-caption text-[#CDBBA0]">{item.label}</p>
                </li>
              ))}
            </ul>
          )}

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

          {inductee.links.length > 0 && (
            <div className="flex flex-wrap gap-2">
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
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
