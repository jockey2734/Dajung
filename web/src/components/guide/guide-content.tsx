"use client";

import Link from "next/link";
import { TutorialReplayButton } from "@/components/tutorial/tutorial-replay-button";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  ArrowUpRight,
  FolderOpen,
  CircleAlert,
  History,
  Info,
  LifeBuoy,
  MessageSquare,
  NotebookPen,
  Search,
  ShieldCheck,
  Trophy,
  UserRound,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import { exampleQuestions } from "@/components/chat/chat-empty-state";
import { CitationDemo } from "@/components/guide/citation-demo";
import { GuideClips } from "@/components/guide/guide-clips";
import { WhatsNew } from "@/components/guide/whats-new";
import {
  type GuideCallout,
  type GuideCard,
  type GuideTopic,
  guideCards,
  intro,
  ROLE_COLUMNS,
  ROLE_LABELS,
  searchCards,
  TOPIC_LABELS,
  topicsFor,
} from "@/lib/guide";
import { type SupportContact, telHref } from "@/lib/support";
import { canAccessAdmin } from "@/lib/admin-access";
import { isExecutive, showsPage } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useEdgeFade } from "@/lib/use-edge-fade";
import type { Role } from "@/types/admin";

// How to use Dajung AI, by role (ADR-034). A card-free handbook (운하 brief,
// 2026-12-16): a sticky contents column with the search box on the left, and one
// editorial column of sections split by 1px hairlines on the right. The text lives
// in lib/guide.ts.
// 역할별 다정 AI 사용법 (ADR-034). 카드 없는 안내서 (운하 브리프, 2026-12-16): 왼쪽에
// 검색창이 든 고정 목차, 오른쪽에 1px 선으로 나눈 섹션들의 한 단. 문구는 lib/guide.ts.

const TOPIC_ICONS: Record<GuideTopic, LucideIcon> = {
  ask: MessageSquare,
  pantry: Warehouse,
  history: History,
  account: UserRound,
  admin: ShieldCheck,
};

// Where each section's link leads and whose colours its icon badge wears: the badge
// sits inside that page's data-page theme, so the tint is the page's own token
// (운하 2026-12-15). The hall badge paints its own dark room with gold.
// 섹션마다 링크가 여는 곳과 아이콘 배지 색. 배지를 그 페이지의 data-page 테마 안에 두어
// 색이 페이지 자기 토큰이 된다 (운하 2026-12-15). 명예의 전당은 어두운 방에 금빛.
const CARD_PAGES: Record<string, { href: string; theme?: string; gate: string }> = {
  ask: { href: "/chat", theme: "chat", gate: "/chat" },
  pantry: { href: "/pantry", theme: "pantry", gate: "/pantry" },
  files: { href: "/files", theme: "files", gate: "/files" },
  info: { href: "/info", theme: "info", gate: "/info" },
  history: { href: "/history", theme: "history", gate: "/history" },
  hall: { href: "/history/hall-of-fame", gate: "/history" },
  activities: { href: "/activities", theme: "activities", gate: "/activities" },
  account: { href: "/me", gate: "/me" },
  admin: { href: "/admin", gate: "/admin" },
};

// Whether this reader can open the page a section links to; a member gets no link to
// 자료 or 정보. /me is everyone's; /admin is owner and president.
// 이 사람이 섹션의 링크 페이지를 열 수 있는지. 일반 부원에게는 자료·정보 링크가 없다.
// /me는 모두, /admin은 운영자·회장.
function canOpen(role: Role | null, gate: string): boolean {
  if (gate === "/me") return true;
  if (gate === "/admin") return role !== null && canAccessAdmin(role);
  return showsPage(role, gate);
}

// Cards that share a topic still get their own icon.
// 같은 주제의 카드도 저마다 아이콘을 갖는다.
const CARD_ICONS: Record<string, LucideIcon> = {
  files: FolderOpen,
  info: NotebookPen,
  hall: Trophy,
  activities: NotebookPen,
};

interface NavItem {
  id: string;
  label: string;
}

// Anchor id of a contents entry; sections leave room above them for the sticky bar.
// 목차 항목의 앵커 id. 섹션 위에는 고정 막대만큼 여백을 둔다.
const anchor = (id: string) => `guide-sec-${id}`;
const SCROLL_MARGIN = "scroll-mt-32 lg:scroll-mt-8";

// Which contents entry is on screen: the last section whose top has passed a line a
// little below the top of the window, or the last one at the very bottom. The document
// itself scrolls (the app layout has no inner scroll box here).
// 화면에 있는 목차 항목: 창 위쪽 조금 아래 선을 지난 마지막 섹션, 맨 아래에서는 마지막
// 섹션. 문서 자체가 스크롤된다 (앱 레이아웃에 안쪽 스크롤 상자가 없다).
function useScrollSpy(items: NavItem[]) {
  const [active, setActive] = useState(items[0]?.id ?? "");
  const lockUntil = useRef(0);
  const key = items.map((item) => item.id).join("|");

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (Date.now() < lockUntil.current) return;
      const line = Math.min(160, window.innerHeight * 0.3);
      let current = items[0]?.id ?? "";
      for (const item of items) {
        const el = document.getElementById(anchor(item.id));
        if (el && el.getBoundingClientRect().top <= line) current = item.id;
      }
      const page = document.documentElement;
      const atBottom = window.scrollY + window.innerHeight >= page.scrollHeight - 2;
      if (atBottom && window.scrollY > 0 && items.length > 0) current = items[items.length - 1].id;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
    // items is rebuilt each render; key holds its content.
    // items는 렌더마다 새로 만들어진다. key가 내용을 담는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // A click marks its entry at once and holds it while the smooth scroll runs.
  // 누른 항목을 바로 표시하고 부드러운 스크롤이 끝날 때까지 유지한다.
  const jump = useCallback((id: string) => {
    lockUntil.current = Date.now() + 900;
    setActive(id);
  }, []);

  return { active: items.some((item) => item.id === active) ? active : (items[0]?.id ?? ""), jump };
}

export function GuideContent({
  role,
  minutes = false,
  contact,
}: {
  // null = /auth/me failed: show the 집행부 guide, never the admin part.
  // null = /auth/me 실패: 집행부 안내를 보이고 관리 부분은 보이지 않는다.
  role: Role | null;
  // The 회의록 page is switched on for this account.
  // 이 계정에 회의록 페이지가 켜져 있다.
  minutes?: boolean;
  contact: SupportContact | null;
}) {
  const cards = useMemo(() => guideCards(role, minutes), [role, minutes]);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searchCards(cards, query);
  const topics = topicsFor(shown).filter((topic): topic is GuideTopic => topic !== "all");
  const rootRef = useRef<HTMLDivElement>(null);

  const items: NavItem[] = [
    // Search narrows the page to matching cards, so 새로 생긴 것 steps aside.
    // 검색은 맞는 카드만 남기므로 새로 생긴 것은 잠시 빠진다.
    ...(searching ? [] : [{ id: "new", label: "새로 생긴 것" }]),
    { id: "roles", label: "역할별 할 수 있는 일" },
    ...topics.map((topic) => ({ id: topic, label: TOPIC_LABELS[topic] })),
    { id: "support", label: "문의" },
  ];
  const { active, jump } = useScrollSpy(items);
  // Fade the edge that still hides content, so a cut pill reads as "swipe for more" (운하 2026-12-23).
  // 아직 숨은 내용이 있는 끝을 흐려, 잘린 알약이 "밀면 더 있음"으로 읽히게 한다 (운하 2026-12-23).
  const tocFade = useEdgeFade<HTMLElement>();

  const go = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    const target = document.getElementById(anchor(id));
    if (!target) return;
    event.preventDefault();
    jump(id);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    target.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "start" });
    target.focus({ preventScroll: true });
    // The address keeps the section, so it can be shared or reloaded in place.
    // 주소에 섹션을 남겨 공유하거나 새로고침해도 그 자리로 온다.
    window.history.replaceState(null, "", `#${anchor(id)}`);
  };

  // Keep the marked pill in view in the phone bar's horizontal row.
  // 휴대폰 막대의 가로 줄에서 표시된 알약이 보이게 한다.
  useEffect(() => {
    const pill = rootRef.current?.querySelector<HTMLElement>(`[data-guide-nav-item="${active}"]`);
    const row = pill?.parentElement?.parentElement;
    if (!pill || !row || row.scrollWidth <= row.clientWidth) return;
    row.scrollTo?.({ left: pill.offsetLeft - 16, behavior: "smooth" });
  }, [active]);

  return (
    <div
      ref={rootRef}
      className="flex w-full max-w-5xl flex-col lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-x-10"
    >
      {/* A plain typographic header: no banner box (운하 brief, 2026-12-16).
          배너 상자 없이 글자만의 머리 (운하 브리프, 2026-12-16). */}
      <header data-guide-header="" className="flex max-w-2xl flex-col gap-2 pb-6 lg:col-start-2 lg:row-start-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="font-heading text-[2rem] leading-tight font-bold text-ink">이용 안내</h1>
          {role && (
            <span className="rounded-full border border-primary/25 bg-canvas px-2.5 py-0.5 text-caption-bold text-primary">
              내 역할 · {ROLE_LABELS[role]}
            </span>
          )}
        </div>
        <p className="text-body text-mocha">역할에 맞춰 다정 AI를 쓰는 법</p>
        <p className="text-body-sm text-taupe">{intro(role)}</p>
        <TutorialReplayButton />
      </header>

      {/* Contents: a sticky column on desktop, a sticky search + pill bar on phones.
          목차: 데스크톱은 고정 단, 휴대폰은 검색창과 알약 줄의 고정 막대. */}
      <aside
        data-guide-sidebar=""
        className="sticky top-0 z-20 -mx-4 flex flex-col gap-2 border-y border-hairline bg-page/95 px-4 py-2.5 backdrop-blur-sm lg:top-8 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mx-0 lg:gap-4 lg:self-start lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none"
      >
        <label className="relative block">
          <span className="sr-only">안내 검색</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-taupe"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="기능 검색"
            className="h-9 w-full rounded-lg border border-hairline bg-canvas pr-9 pl-8 text-base text-ink placeholder:text-taupe focus-visible:border-primary focus-visible:outline-none sm:text-body-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {searching && (
            <button
              type="button"
              aria-label="검색어 지우기"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-taupe hover:bg-surface hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <nav
          ref={tocFade.ref}
          onScroll={tocFade.onScroll}
          aria-label="안내 목차"
          className={cn(
            "-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:overflow-visible lg:px-0 lg:[mask-image:none]",
            tocFade.fadeClass,
          )}
        >
          <ul className="flex gap-1.5 lg:flex-col lg:gap-0.5 lg:border-l lg:border-hairline">
            {items.map((item) => {
              const on = item.id === active;
              return (
                <li key={item.id} className="shrink-0">
                  <a
                    href={`#${anchor(item.id)}`}
                    data-guide-nav-item={item.id}
                    aria-current={on ? "location" : undefined}
                    onClick={(event) => go(event, item.id)}
                    className={cn(
                      "block rounded-full border px-3 py-1 text-body-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      "lg:-ml-px lg:rounded-none lg:border-0 lg:border-l-2 lg:py-1.5 lg:pr-2 lg:pl-4",
                      on
                        ? "border-primary bg-primary text-primary-foreground lg:border-primary lg:bg-transparent lg:font-semibold lg:text-ink"
                        : "border-hairline bg-canvas text-mocha hover:text-ink lg:border-transparent lg:bg-transparent",
                    )}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>

      <div data-guide-column="" className="flex max-w-2xl min-w-0 flex-col pt-6 lg:col-start-2 lg:row-start-2 lg:pt-0">
        {/* Newest releases first, then the rest of the handbook (운하 brief, 2026-12-18).
            최신 버전을 먼저, 그다음 안내서 (운하 브리프, 2026-12-18). */}
        {!searching && (
          <WhatsNew
            role={role}
            id={anchor("new")}
            className={cn("-mx-3 mb-8 border-b border-hairline px-3 pb-8", SCROLL_MARGIN)}
          />
        )}
        <RoleComparison role={role} />

        {shown.length > 0 ? (
          topics.map((topic) => (
            <div key={topic} id={anchor(topic)} tabIndex={-1} className={cn("outline-none", SCROLL_MARGIN)}>
              {shown
                .filter((card) => card.topic === topic)
                .map((card) => (
                  <GuideSection key={card.id} card={card} role={role} />
                ))}
            </div>
          ))
        ) : (
          <p className="-mx-3 border-t border-hairline px-3 py-12 text-center text-body-sm text-taupe">
            &lsquo;{query.trim()}&rsquo;에 맞는 안내가 없습니다. 아래 문의처로 물어봐 주세요.
          </p>
        )}

        <section
          id={anchor("support")}
          tabIndex={-1}
          aria-labelledby="guide-support"
          className={cn("-mx-3 flex flex-col gap-3 border-t border-hairline px-3 py-8 outline-none", SCROLL_MARGIN)}
        >
          <h2 id="guide-support" className="flex items-center gap-2.5 text-heading-4 font-semibold text-ink">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
              <LifeBuoy className="size-4" />
            </span>
            문의
          </h2>
          <div className="pl-[2.375rem] max-sm:pl-0">
            <SupportCard contact={contact} />
          </div>
        </section>
      </div>
    </div>
  );
}

// Three columns split by 1px rules; the reader's own column wears a 2px accent line on
// top and 나 (운하 brief, 2026-12-16). Phones stack them with rules between.
// 1px 선으로 나눈 세 단. 내 역할 단은 위에 2px 강조 선과 '나' (운하 브리프, 2026-12-16).
// 휴대폰은 선을 사이에 두고 쌓는다.
function RoleComparison({ role }: { role: Role | null }) {
  return (
    <section
      id={anchor("roles")}
      tabIndex={-1}
      aria-labelledby="guide-roles"
      className={cn("flex flex-col gap-4 pb-8 outline-none", SCROLL_MARGIN)}
    >
      <h2 id="guide-roles" className="text-heading-4 font-semibold text-ink">
        역할별 할 수 있는 일
      </h2>
      <div
        data-guide-roles=""
        className="grid grid-cols-1 divide-y divide-hairline md:grid-cols-3 md:divide-x md:divide-y-0"
      >
        {ROLE_COLUMNS.map((column) => {
          const mine = role !== null && column.roles.includes(role);
          return (
            <div
              key={column.label}
              data-mine={mine || undefined}
              className={cn(
                "flex flex-col gap-2 py-4 md:px-5 md:pb-1 md:first:pl-0 md:last:pr-0",
                mine && "shadow-[inset_0_2px_0_var(--primary)]",
              )}
            >
              <p className={cn("flex items-center gap-2 text-body-sm font-semibold", mine ? "text-primary" : "text-ink")}>
                {column.label}
                {mine && (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-micro text-primary-foreground">나</span>
                )}
              </p>
              <ul className="flex flex-col gap-1 text-body-sm text-mocha">
                {column.items.map((item) => (
                  <li key={item} className="flex gap-1.5">
                    <span aria-hidden className="text-taupe">
                      ·
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// One feature as one full-width row under a 1px rule: tinted icon, title and ↗, then its
// lines and compact notes (운하 brief, 2026-12-16; was a bento card). A row whose page this
// reader can open is one link: the title link stretches over the row, which tints on hover.
// A row the role cannot open has no link.
// 기능 하나를 1px 선 아래 전체 폭 줄 하나로: 옅은 아이콘, 제목과 ↗, 그 아래 설명과 짧은
// 안내 (운하 브리프, 2026-12-16. 예전엔 벤토 카드). 이 사람이 열 수 있는 페이지의 줄은
// 통째로 링크: 제목 링크가 줄 전체를 덮고 hover 때 옅게 물든다. 못 여는 줄은 링크가 없다.
function GuideSection({ card, role }: { card: GuideCard; role: Role | null }) {
  const Icon = CARD_ICONS[card.id] ?? TOPIC_ICONS[card.topic];
  const page = CARD_PAGES[card.id];
  const ask = card.id === "ask";
  const link = page && !ask && canOpen(role, page.gate) ? page.href : null;
  return (
    <section
      aria-labelledby={`guide-${card.id}`}
      data-guide-row={card.id}
      data-guide-tile={link ? "" : undefined}
      className={cn(
        "relative flex flex-col gap-3 border-t border-hairline text-pretty",
        SCROLL_MARGIN,
        "-mx-3 px-3", ask ? "py-8" : "py-6",
        link &&
          "group transition-colors duration-150 hover:bg-canvas/60 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-[-2px] has-[a:focus-visible]:outline-primary",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id={`guide-${card.id}`}
          className={cn("flex items-center gap-2.5 font-semibold text-ink", ask ? "text-heading-3" : "text-heading-4")}
        >
          <span
            aria-hidden
            data-page={page?.theme}
            data-guide-badge={card.id}
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-lg",
              card.id === "hall" ? "bg-[#241710] text-[#E0B25B]" : "bg-primary-soft text-primary",
            )}
          >
            <Icon className="size-4" />
          </span>
          {link ? (
            // The ::after covers the row, so the whole row is the link; its name stays the title.
            // ::after가 줄 전체를 덮어 줄 전체가 링크가 된다. 링크 이름은 제목 그대로.
            <Link href={link} className="outline-none after:absolute after:inset-0 after:content-['']">
              {card.title}
            </Link>
          ) : (
            card.title
          )}
        </h2>
        {link && (
          <ArrowUpRight
            aria-hidden
            data-guide-arrow=""
            className="size-4 shrink-0 text-taupe transition-colors group-hover:text-ink"
          />
        )}
      </div>
      {card.lead && <p className="text-body-sm text-taupe">{card.lead}</p>}
      {ask ? (
        <AskBody card={card} role={role} />
      ) : (
        <>
          {card.points.length > 0 && (
            // Size and colour stay out of cn(): tailwind-merge reads text-body-sm as a colour
            // and would drop it next to text-mocha.
            // 크기와 색은 cn() 밖에 둔다. tailwind-merge가 text-body-sm을 색으로 보고
            // text-mocha 옆에서 지워 버린다.
            <ul className="flex flex-col gap-2 pl-[2.375rem] text-body-sm text-mocha max-sm:pl-0">
              {card.points.map((point) => (
                <li key={point}>
                  <PointText text={point} />
                </li>
              ))}
            </ul>
          )}
          {card.clips && card.clips.length > 0 && (
            <GuideClips clips={card.clips} className="pl-[2.375rem] max-sm:pl-0" />
          )}
          {card.callouts.length > 0 && (
            <div className="flex flex-col gap-1.5 pl-[2.375rem] max-sm:pl-0">
              {card.callouts.map((callout) => (
                <Callout key={callout.text} callout={callout} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// 질문하기, the page's centrepiece: the tips as a labelled list (label left, text right
// from sm), then one warm playground with the [1] demo and the example chips, then the
// notes as footnotes under a hairline (운하 brief, 2026-12-16).
// 페이지의 중심 질문하기: 소제목 붙은 팁 목록(sm부터 소제목 왼쪽, 글 오른쪽), 그다음
// [1] 체험과 예시 질문을 담은 따뜻한 놀이 패널 하나, 끝으로 선 아래 각주 (운하 브리프,
// 2026-12-16).
function AskBody({ card, role }: { card: GuideCard; role: Role | null }) {
  return (
    <div className="flex flex-col gap-6">
      {card.points.length > 0 && (
        <dl data-guide-tips="" className="flex flex-col gap-3.5 sm:grid sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-x-5">
          {card.points.map((point) =>
            card.labels?.[point] ? (
              <div key={point} className="flex flex-col gap-0.5 sm:contents">
                <dt>
                  <strong className="text-body-sm font-semibold text-ink">{card.labels[point]}</strong>
                </dt>
                <dd className="text-body-sm text-mocha">{point}</dd>
              </div>
            ) : (
              <dd key={point} className="text-body-sm text-mocha sm:col-span-2">
                {point}
              </dd>
            ),
          )}
        </dl>
      )}
      {card.clips && card.clips.length > 0 && <GuideClips clips={card.clips} />}
      {card.demo === "citation" && (
        <div
          data-guide-playground=""
          className="flex flex-col gap-4 rounded-xl border border-hairline bg-playground p-4 sm:p-5"
        >
          <CitationDemo />
          <TryQuestions member={role !== null && !isExecutive(role)} />
        </div>
      )}
      {card.callouts.length > 0 && <CalloutStrip callouts={card.callouts} />}
    </div>
  );
}

// Quiet footnotes under a hairline, side by side from md with a 1px rule between; small
// icons, no boxes (운하 improve.md, 2026-12-15). The caution note keeps its alert colour.
// 선 아래 조용한 각주. md부터 나란히, 사이는 1px 선. 작은 아이콘, 상자 없음 (운하
// improve.md, 2026-12-15). 주의 안내는 경고 색을 유지한다.
function CalloutStrip({ callouts }: { callouts: GuideCallout[] }) {
  return (
    <div
      data-guide-strip=""
      className={cn(
        "grid grid-cols-1 divide-y divide-hairline border-t border-hairline",
        callouts.length > 1 && "md:grid-cols-2 md:divide-x md:divide-y-0",
      )}
    >
      {callouts.map((callout) => {
        const caution = callout.tone === "caution";
        const Icon = caution ? CircleAlert : Info;
        return (
          <p
            key={callout.text}
            data-tone={callout.tone}
            className={cn(
              "flex gap-2 py-3",
              callouts.length > 1 && "md:px-5 md:pt-4 md:pb-0 md:first:pl-0 md:last:pr-0",
              caution ? "text-caution-ink" : "text-mocha",
            )}
          >
            <Icon aria-hidden className={cn("mt-px size-3.5 shrink-0", caution ? "text-caution-icon" : "text-taupe")} />
            <span className="text-caption">{callout.text}</span>
          </p>
        );
      })}
    </div>
  );
}

// A compact note line under a section's text: icon and text, no box (운하 brief,
// 2026-12-16; was a tinted strip). Cautions keep their amber alert colour.
// 섹션 글 아래의 짧은 안내 줄: 아이콘과 글, 상자 없음 (운하 브리프, 2026-12-16. 예전엔
// 옅은 띠). 주의는 호박색 경고 색을 유지한다.
function Callout({ callout }: { callout: GuideCallout }) {
  const caution = callout.tone === "caution";
  const Icon = caution ? CircleAlert : Info;
  return (
    <p data-tone={callout.tone} className={cn("flex gap-2", caution ? "text-caution-ink" : "text-mocha")}>
      <Icon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", caution ? "text-caution-icon" : "text-taupe")} />
      {/* The size sits on the span: in cn() above, tailwind-merge would drop it as a colour.
          크기는 span에 둔다. 위 cn() 안에서는 tailwind-merge가 색으로 보고 지운다. */}
      <span className="text-body-sm">{callout.text}</span>
    </p>
  );
}

// "계정: …" lines get a bold lead-in so long lists scan by keyword (운하 2026-12-15).
// "계정: …" 같은 줄은 앞 낱말을 굵게 — 긴 목록을 낱말로 훑게 (운하 2026-12-15).
function PointText({ text }: { text: string }) {
  const match = text.match(/^([^:.]{1,14}): ([\s\S]+)$/);
  if (!match) return <>{text}</>;
  return (
    <>
      <strong className="font-semibold text-espresso">{match[1]}:</strong> {match[2]}
    </>
  );
}

// Example questions to try: each opens the chat with the question filled in, unsent
// (운하 2026-12-15). The same checked lists as the chat's first screen.
// 해 볼 예시 질문: 누르면 질문이 채워진 채팅이 열리고, 보내지는 않는다 (운하 2026-12-15).
// 채팅 첫 화면과 같은 확인된 목록.
function TryQuestions({ member }: { member: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-taupe">눌러서 채팅에서 해 보기</p>
      <div className="flex flex-wrap gap-1.5">
        {exampleQuestions(member).map((question) => (
          <Link
            key={question}
            href={`/chat?ask=${encodeURIComponent(question)}`}
            className="rounded-full border border-hairline bg-canvas px-3 py-1 text-body-sm text-mocha transition-colors hover:border-hairline-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {question}
          </Link>
        ))}
      </div>
    </div>
  );
}

function SupportCard({ contact }: { contact: SupportContact | null }) {
  if (!contact) {
    return (
      <p className="text-body-sm text-taupe">문의처가 아직 설정되지 않았습니다. 집행부에 문의해 주세요.</p>
    );
  }
  const tel = contact.phone ? telHref(contact.phone) : null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm text-taupe">오류가 나거나 쓰다가 막히면 편하게 연락 주세요.</p>
      {contact.name && <p className="text-body-sm font-medium text-ink">{contact.name}</p>}
      <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1.5 text-body-sm">
        {contact.email && (
          <>
            <dt className="text-taupe">이메일</dt>
            <dd>
              <a href={`mailto:${contact.email}`} className="text-ink underline underline-offset-2">
                {contact.email}
              </a>
            </dd>
          </>
        )}
        {contact.phone && (
          <>
            <dt className="text-taupe">전화</dt>
            <dd>
              {tel ? (
                <a href={tel} className="text-ink underline underline-offset-2">
                  {contact.phone}
                </a>
              ) : (
                contact.phone
              )}
            </dd>
          </>
        )}
      </dl>
      {contact.issuesUrl && (
        <div className="flex flex-col gap-2">
          <a
            href={contact.issuesUrl}
            target="_blank"
            rel="noreferrer"
            className="text-body-sm text-ink underline underline-offset-2"
          >
            GitHub Issues에 버그·제안 남기기
          </a>
          <Callout
            callout={{
              tone: "caution",
              text: "누구나 볼 수 있는 공개 페이지입니다. 개인정보나 동아리 자료는 올리지 마세요.",
            }}
          />
        </div>
      )}
    </div>
  );
}
