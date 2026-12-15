import { useId } from "react";

// Quiet props for the empty shelf spaces (운하 2026-12-15): a small stack of old
// tea and coffee books with one leaning, and a clay teapot (자사호) with two cups.
// Decoration only — hidden from screen readers, never clickable — and soft so the real
// tins stay the heroes. Sized like real things next to the tins: the books reach about
// 55% of the cell height, the teapot set matches (운하 improve.md, 2026-12-15); both
// shrink with a narrow cell.
// 빈 선반 자리의 조용한 소품 (운하 2026-12-15): 한 권이 기댄 차·커피 책 몇 권, 자사호와
// 찻잔 두 개. 장식일 뿐이라 화면 읽기에서 숨기고 누를 수 없으며, 실제 통이 주인공으로
// 남도록 옅게 둔다. 크기는 통 옆의 실물처럼: 책은 칸 높이의 55% 남짓, 자사호도 그에
// 맞춘다 (운하 improve.md, 2026-12-15). 칸이 좁으면 함께 줄어든다.

function ContactShadow({ width }: { width: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -bottom-1 left-1/2 h-2.5 -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgba(52,34,18,0.3),transparent)]"
      style={{ width }}
    />
  );
}

export function BookStack() {
  return (
    <span aria-hidden data-shelf-prop="books" className="pointer-events-none relative mx-auto block w-[min(10.25rem,80%)] opacity-90">
      <svg viewBox="0 0 92 84" className="relative block h-auto w-full" focusable="false">
        {/* Three books standing. 선 책 세 권. */}
        <rect x="4" y="18" width="15" height="66" rx="1.5" fill="var(--color-book-sage)" />
        <rect x="4" y="26" width="15" height="2" fill="rgba(255,255,255,0.45)" />
        <rect x="4" y="72" width="15" height="2" fill="rgba(255,255,255,0.45)" />
        <rect x="20" y="10" width="13" height="74" rx="1.5" fill="var(--color-label-paper)" stroke="rgba(120,92,62,0.35)" />
        <rect x="23" y="20" width="7" height="22" rx="1" fill="var(--color-oak-light)" />
        <rect x="34" y="22" width="14" height="62" rx="1.5" fill="var(--color-book-terracotta)" />
        <rect x="34" y="30" width="14" height="1.5" fill="rgba(255,230,200,0.5)" />
        {/* The leaning one, tipped -8°. -8°로 기댄 한 권. */}
        <g transform="rotate(-8 52 84)">
          <rect x="50" y="14" width="13" height="70" rx="1.5" fill="var(--color-roast)" />
          <rect x="50" y="22" width="13" height="1.5" fill="rgba(255,230,200,0.45)" />
          <rect x="50" y="74" width="13" height="1.5" fill="rgba(255,230,200,0.45)" />
        </g>
      </svg>
      <ContactShadow width="96%" />
    </span>
  );
}

export function TeapotSet() {
  const sheen = useId();
  return (
    <span aria-hidden data-shelf-prop="teapot" className="pointer-events-none relative mx-auto block w-[min(12.5rem,94%)] opacity-90">
      <svg viewBox="0 0 112 60" className="relative block h-auto w-full" focusable="false">
        {/* 자사호: squat clay body, flat lid with a knob, a short spout and a loop handle.
            자사호: 낮은 흙 몸통, 꼭지 달린 납작한 뚜껑, 짧은 부리, 고리 손잡이. */}
        <path d="M14 30 C4 26 2 20 6 18 C10 22 14 26 18 28 Z" fill="var(--color-clay)" />
        <path d="M58 26 C70 22 72 40 60 44" fill="none" stroke="var(--color-clay)" strokeWidth="4.5" strokeLinecap="round" />
        <ellipse cx="38" cy="38" rx="23" ry="19" fill="var(--color-clay)" />
        <ellipse cx="38" cy="38" rx="23" ry="19" fill={`url(#${sheen})`} />
        <ellipse cx="38" cy="21" rx="12" ry="3.5" fill="#9B5A3F" />
        <ellipse cx="38" cy="17.5" rx="3.5" ry="2.5" fill="#9B5A3F" />
        <rect x="22" y="55" width="32" height="3" rx="1.5" fill="#6F3A26" />
        {/* Two small cups. 작은 찻잔 두 개. */}
        <path d="M74 44 h14 l-2 13 h-10 z" fill="var(--color-label-paper)" stroke="rgba(120,92,62,0.35)" />
        <path d="M74 44 h14" stroke="var(--color-tea-green)" strokeOpacity="0.5" strokeWidth="1.5" />
        <path d="M92 44 h14 l-2 13 h-10 z" fill="var(--color-label-paper)" stroke="rgba(120,92,62,0.35)" />
        <path d="M92 44 h14" stroke="var(--color-tea-green)" strokeOpacity="0.5" strokeWidth="1.5" />
        <defs>
          <radialGradient id={sheen} cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor="rgba(255,220,190,0.35)" />
            <stop offset="0.6" stopColor="rgba(255,220,190,0)" />
            <stop offset="1" stopColor="rgba(40,16,8,0.25)" />
          </radialGradient>
        </defs>
      </svg>
      <ContactShadow width="100%" />
    </span>
  );
}
