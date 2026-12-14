"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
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
import { PageHeader } from "@/components/shell/page-header";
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
import type { Role } from "@/types/admin";

// How to use Dajung AI, by role (ADR-034). Card layout with a role comparison,
// topic tabs, a search box and callouts (2026-12-13); the text lives in
// lib/guide.ts.
// 역할별 다정 AI 사용법 (ADR-034). 역할 비교, 주제 탭, 검색창, 강조 상자가 있는
// 카드 배치 (2026-12-13). 문구는 lib/guide.ts에 있다.

const TOPIC_ICONS: Record<GuideTopic, LucideIcon> = {
  ask: MessageSquare,
  pantry: Warehouse,
  history: History,
  account: UserRound,
  admin: ShieldCheck,
};

// Where each section's 바로 가기 leads and whose colours its icon badge wears: the badge
// sits inside that page's data-page theme, so the tint is the page's own token
// (운하 2026-12-15). The hall badge paints its own dark room with gold.
// 섹션마다 바로 가기 대상과 아이콘 배지 색. 배지를 그 페이지의 data-page 테마 안에 두어
// 색이 페이지 자기 토큰이 된다 (운하 2026-12-15). 명예의 전당은 어두운 방에 금빛.
const CARD_PAGES: Record<string, { href: string; theme?: string; gate: string }> = {
  ask: { href: "/chat", theme: "chat", gate: "/chat" },
  pantry: { href: "/pantry", theme: "pantry", gate: "/pantry" },
  files: { href: "/files", theme: "files", gate: "/files" },
  info: { href: "/info", theme: "info", gate: "/info" },
  history: { href: "/history", theme: "history", gate: "/history" },
  hall: { href: "/history/hall-of-fame", gate: "/history" },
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
};

export function GuideContent({
  role,
  contact,
}: {
  // null = /auth/me failed: show the 집행부 guide, never the admin part.
  // null = /auth/me 실패: 집행부 안내를 보이고 관리 부분은 보이지 않는다.
  role: Role | null;
  contact: SupportContact | null;
}) {
  const cards = useMemo(() => guideCards(role), [role]);
  const [topic, setTopic] = useState<GuideTopic | "all">("all");
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searchCards(
    searching || topic === "all" ? cards : cards.filter((card) => card.topic === topic),
    query,
  );

  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        icon={BookOpen}
        title="이용 안내"
        action={
          role && (
            <span className="rounded-full border border-primary/25 bg-canvas px-3 py-1 text-caption-bold text-primary">
              내 역할 · {ROLE_LABELS[role]}
            </span>
          )
        }
      >
        <p>역할에 맞춰 다정 AI를 쓰는 법</p>
      </PageHeader>

      <p className="text-body-sm text-mocha">{intro(role)}</p>

      <RoleComparison role={role} />

      {/* Folder tabs on the left, a slim search on the right; the active tab merges
          into one white sheet below (editorial layout, 운하 2026-12-13). Phones put
          the search above the tabs.
          왼쪽 폴더 탭, 오른쪽 작은 검색창. 선택한 탭은 아래 흰 종이 한 장과 이어진다
          (편집형 배치, 운하 2026-12-13). 휴대폰은 검색창이 탭 위로 간다. */}
      <div className="flex flex-col">
        <div className="flex flex-col-reverse gap-3 md:flex-row md:items-end md:justify-between md:gap-4">
          <div
            role="group"
            aria-label="주제"
            className="relative z-10 -mb-px flex overflow-x-auto [scrollbar-width:none]"
          >
            {topicsFor(cards).map((value) => {
              const on = value === topic;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTopic(value)}
                  className={cn(
                    "shrink-0 rounded-t-xl border px-4 py-2.5 text-body-sm transition-colors",
                    on
                      ? "border-hairline border-b-canvas bg-canvas font-semibold text-ink"
                      : "border-transparent text-mocha hover:text-ink",
                  )}
                >
                  {value === "all" ? "전체 보기" : TOPIC_LABELS[value]}
                </button>
              );
            })}
          </div>
          <label className="relative block md:mb-2 md:w-60 md:shrink-0">
            <span className="sr-only">안내 검색</span>
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-taupe"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                // A search covers every topic, so the tabs go back to 전체 보기.
                // 검색은 모든 주제를 보므로 탭은 전체 보기로 돌아간다.
                setQuery(event.target.value);
                setTopic("all");
              }}
              placeholder="기능 검색 (예: 메모리, 자정)"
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
        </div>

        <div className="overflow-hidden rounded-2xl rounded-tl-none border border-hairline bg-canvas">
          {shown.length > 0 ? (
            // -mb-px tucks the last row's divider under the sheet's own edge.
            // -mb-px로 마지막 줄 구분선을 종이 가장자리 밑으로 숨긴다.
            <div className="-mb-px grid grid-cols-1 md:grid-cols-2">
              {withColumns(shown).map(({ card, left }) => (
                <GuideSection key={card.id} card={card} left={left} role={role} />
              ))}
            </div>
          ) : (
            <p className="px-6 py-12 text-center text-body-sm text-taupe">
              &lsquo;{query.trim()}&rsquo;에 맞는 안내가 없습니다. 아래 문의처로 물어봐 주세요.
            </p>
          )}
        </div>
      </div>

      <section
        aria-labelledby="guide-support"
        className="flex flex-col gap-3 rounded-2xl border border-hairline-soft bg-canvas/70 p-6"
      >
        <h2 id="guide-support" className="flex items-center gap-2 text-body-md font-semibold text-ink">
          <LifeBuoy aria-hidden className="size-4 text-primary" />
          문의
        </h2>
        <SupportCard contact={contact} />
      </section>
    </div>
  );
}

function RoleComparison({ role }: { role: Role | null }) {
  return (
    <section aria-labelledby="guide-roles" className="flex flex-col gap-3">
      <h2 id="guide-roles" className="text-body-md font-semibold text-ink">
        역할별 할 수 있는 일
      </h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {ROLE_COLUMNS.map((column) => {
          const mine = role !== null && column.roles.includes(role);
          return (
            <div
              key={column.label}
              data-mine={mine || undefined}
              className={cn(
                "flex flex-col gap-2 rounded-xl border p-4",
                mine ? "border-transparent bg-primary-soft" : "border-hairline-soft bg-canvas/70",
              )}
            >
              <p className="flex items-center gap-2 text-body-sm font-semibold text-ink">
                {column.label}
                {mine && (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-micro text-primary-foreground">
                    나
                  </span>
                )}
              </p>
              <ul className="flex flex-col gap-1 text-body-sm text-mocha">
                {column.items.map((item) => (
                  <li key={item} className="flex gap-1.5">
                    <span aria-hidden className="text-primary">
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

// Which half-width sections sit in the left column (they get the middle divider).
// 반폭 구역 중 왼쪽 칸에 놓이는 것 (가운데 구분선을 갖는다).
function withColumns(cards: GuideCard[]): { card: GuideCard; left: boolean }[] {
  let column = 0;
  return cards.map((card) => {
    if (card.wide) {
      column = 0;
      return { card, left: false };
    }
    const left = column % 2 === 0;
    column += 1;
    return { card, left };
  });
}

// One topic inside the sheet: no box of its own, only hairline dividers.
// 종이 안의 주제 하나: 자기 상자 없이 얇은 구분선만.
function GuideSection({ card, left, role }: { card: GuideCard; left: boolean; role: Role | null }) {
  const Icon = CARD_ICONS[card.id] ?? TOPIC_ICONS[card.topic];
  const page = CARD_PAGES[card.id];
  const link = page && card.id !== "ask" && canOpen(role, page.gate) ? page.href : null;
  const side = card.demo !== undefined || (card.wide === true && card.callouts.length > 0);
  return (
    <section
      aria-labelledby={`guide-${card.id}`}
      className={cn(
        "flex flex-col gap-3 border-b border-hairline-soft p-6 text-pretty sm:p-7",
        card.wide && "md:col-span-2",
        left && "md:border-r",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={`guide-${card.id}`} className="flex items-center gap-2.5 text-body-md font-semibold text-ink">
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
          {card.title}
        </h2>
        {link && (
          <Link
            href={link}
            className="inline-flex shrink-0 items-center gap-1 text-caption text-taupe transition-colors hover:text-ink"
          >
            바로 가기
            <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        )}
      </div>
      {card.lead && <p className="text-body-sm text-taupe">{card.lead}</p>}
      <div className={cn("flex flex-col gap-3", side && "md:grid md:grid-cols-2 md:items-start md:gap-7")}>
        {card.points.length > 0 && (
          <ul
            className={cn(
              "flex list-disc flex-col gap-1.5 pl-5 text-body-sm text-ink marker:text-hairline-strong",
              card.wide && !side && "md:block md:columns-2 md:gap-7 md:[&>li]:mb-1.5 md:[&>li]:break-inside-avoid",
            )}
          >
            {card.points.map((point) => (
              <li key={point}>
                <PointText text={point} />
              </li>
            ))}
          </ul>
        )}
        {(card.demo || card.callouts.length > 0) && (
          <div className="flex flex-col gap-2.5">
            {card.demo === "citation" && <CitationDemo />}
            {card.id === "ask" && <TryQuestions member={role !== null && !isExecutive(role)} />}
            {card.callouts.map((callout) => (
              <Callout key={callout.text} callout={callout} />
            ))}
          </div>
        )}
      </div>
    </section>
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
            className="rounded-full border border-hairline bg-canvas px-3 py-1 text-body-sm text-mocha transition-colors hover:border-hairline-strong hover:text-ink"
          >
            {question}
          </Link>
        ))}
      </div>
    </div>
  );
}

// A borderless tinted strip with a left accent for rules worth noticing.
// 눈여겨볼 규칙을 담는 테두리 없는 옅은 띠, 왼쪽에 강조 선.
function Callout({ callout }: { callout: GuideCallout }) {
  const caution = callout.tone === "caution";
  const Icon = caution ? CircleAlert : Info;
  return (
    <p
      data-tone={callout.tone}
      className={cn(
        "flex gap-2 rounded-lg border-l-2 px-3.5 py-2.5",
        caution
          ? "border-[#C98A2E]/70 bg-[#FBF1DF] text-body-sm text-[#6B4513]"
          : "border-primary/40 bg-surface/70 text-caption text-mocha",
      )}
    >
      <Icon
        aria-hidden
        className={cn("shrink-0", caution ? "mt-0.5 size-4 text-[#B7701B]" : "mt-px size-3.5 text-taupe")}
      />
      <span>{callout.text}</span>
    </p>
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
