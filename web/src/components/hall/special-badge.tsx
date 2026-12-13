import { Sparkle, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HallBadge } from "@/types/hall-of-fame";

// Icons, not ⚡/✦ characters: a PC without an emoji font draws them as empty boxes.
// ⚡/✦ 글자 대신 아이콘: 이모지 글꼴이 없는 PC는 빈 네모로 그린다.
export const BADGE_LABELS: Record<HallBadge, string> = { creator: "다정 AI 제작자", founder: "창립" };

// The mark that replaces the category on a card and sits in the popup header
// (운하 2026-12-13): the creator's shimmers gold-emerald, the founder's is plain gold.
// 카드의 분류 자리와 팝업 머리에 붙는 표시 (운하 2026-12-13): 제작자는 금빛·에메랄드로
// 일렁이고, 창립은 차분한 금빛.
export function SpecialBadge({
  badge,
  className,
  onSecret,
}: {
  badge: HallBadge;
  className?: string;
  // The creator card's easter egg. The badge sits inside the card's button, and a
  // button cannot hold another, so this is a mouse/touch secret: the click is kept
  // from reaching the card, which would open the dialog.
  // 제작자 카드의 숨은 장치. 배지가 카드 버튼 안에 있고 버튼 안에 버튼은 못 두니,
  // 마우스·터치 전용이다. 클릭이 카드에 닿아 대화상자를 열지 않게 막는다.
  // Gets the badge box, so the celebration can start from it.
  // 배지 위치를 받아 축하가 거기서 시작된다.
  onSecret?: (from: DOMRect) => void;
}) {
  if (badge === "creator") {
    return (
      <span
        data-badge="creator"
        onClick={
          onSecret
            ? (event) => {
                event.stopPropagation();
                event.preventDefault();
                onSecret(event.currentTarget.getBoundingClientRect());
              }
            : undefined
        }
        className={cn(
          "hall-creator-badge inline-flex items-center gap-1 rounded-full border border-[#E0B25B]/55 bg-[#1E140E]/70 px-2 py-0.5 text-caption-bold whitespace-nowrap",
          onSecret && "cursor-pointer",
          className,
        )}
      >
        <Zap aria-hidden className="size-3 fill-[#F1CD86] text-[#F1CD86]" />
        <span className="hall-shimmer-text">{BADGE_LABELS.creator}</span>
      </span>
    );
  }
  return (
    <span
      data-badge="founder"
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-[#E0B25B]/65 bg-[#E0B25B]/15 px-2 py-0.5 text-caption-bold whitespace-nowrap text-[#F1CD86]",
        className,
      )}
    >
      <Sparkle aria-hidden className="size-3 fill-current" />
      {BADGE_LABELS.founder}
    </span>
  );
}
