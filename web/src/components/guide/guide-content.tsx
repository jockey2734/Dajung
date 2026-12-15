"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowUpRight,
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

// Where each section's tile leads and whose colours its icon badge wears: the badge
// sits inside that page's data-page theme, so the tint is the page's own token
// (운하 2026-12-15). The hall badge paints its own dark room with gold.
// 섹션마다 타일이 여는 곳과 아이콘 배지 색. 배지를 그 페이지의 data-page 테마 안에 두어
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

      {/* Underline tabs on the left, a slim search on the right, standing apart above
          a bento grid of section cards (운하 2026-12-15; was folder tabs on one sheet,
          2026-12-13). Phones put the search above the tabs.
          왼쪽 밑줄 탭, 오른쪽 작은 검색창이 섹션 카드 벤토 격자 위에 따로 선다 (운하
          2026-12-15. 예전엔 한 장의 종이에 붙은 폴더 탭, 2026-12-13). 휴대폰은 검색창이
          탭 위로 간다. */}
      <div className="flex flex-col gap-4">
        {/* One full-width 1px hairline under the tabs and the search; the active tab's
            underline sits on it (운하 improve.md, 2026-12-15).
            탭과 검색창 아래 전체 폭 1px 선 하나. 선택된 탭의 밑줄이 그 위에 얹힌다
            (운하 improve.md, 2026-12-15). */}
        <div
          data-guide-toolbar=""
          className="flex flex-col-reverse gap-3 border-b border-hairline md:flex-row md:items-end md:justify-between md:gap-4"
        >
          <div
            role="group"
            aria-label="주제"
            className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none] md:flex-1"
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
                    "h-10 shrink-0 border-b-2 px-3 text-body-sm whitespace-nowrap transition-colors",
                    on ? "border-espresso font-semibold text-ink" : "border-transparent text-mocha hover:text-ink",
                  )}
                >
                  {value === "all" ? "전체 보기" : TOPIC_LABELS[value]}
                </button>
              );
            })}
          </div>
          <label className="relative block md:mb-1 md:w-60 md:shrink-0">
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

        {shown.length > 0 ? (
          <div data-guide-grid="" className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {shown.map((card) => (
              <GuideSection key={card.id} card={card} role={role} />
            ))}
          </div>
        ) : (
          <p className="rounded-2xl border border-hairline bg-canvas px-6 py-12 text-center text-body-sm text-taupe">
            &lsquo;{query.trim()}&rsquo;에 맞는 안내가 없습니다. 아래 문의처로 물어봐 주세요.
          </p>
        )}
      </div>

      <section
        aria-labelledby="guide-support"
        className="flex flex-col gap-3 rounded-2xl border border-hairline-soft bg-canvas/70 p-6"
      >
        <h2 id="guide-support" className="flex items-center gap-2 text-heading-4 font-semibold text-ink">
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
      <h2 id="guide-roles" className="text-heading-4 font-semibold text-ink">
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

// One topic as its own bento card; 질문하기 and 관리 span both columns (wide). A card
// whose page this reader can open is one clickable tile: the title link stretches over
// the whole card, an ↗ sits top-right, and it lifts a little on hover (motion-safe only).
// A card the role cannot open stays a plain card with no link (운하 improve.md, 2026-12-15).
// 주제 하나를 자기 벤토 카드로. 질문하기와 관리는 두 칸을 다 쓴다 (wide). 이 사람이 열 수
// 있는 페이지의 카드는 통째로 누르는 타일: 제목 링크가 카드 전체를 덮고, 오른쪽 위에 ↗,
// hover 때 살짝 들린다 (움직임 허용 시만). 역할상 못 여는 카드는 링크 없는 그냥 카드
// (운하 improve.md, 2026-12-15).
function GuideSection({ card, role }: { card: GuideCard; role: Role | null }) {
  const Icon = CARD_ICONS[card.id] ?? TOPIC_ICONS[card.topic];
  const page = CARD_PAGES[card.id];
  const link = page && card.id !== "ask" && canOpen(role, page.gate) ? page.href : null;
  const ask = card.id === "ask";
  return (
    <section
      aria-labelledby={`guide-${card.id}`}
      data-guide-tile={link ? "" : undefined}
      className={cn(
        "relative flex flex-col gap-3 rounded-2xl border border-hairline bg-canvas p-5 text-pretty shadow-[0_1px_2px_rgba(66,42,30,0.04)] sm:p-6",
        card.wide && "md:col-span-2",
        link &&
          "group transition-[translate,box-shadow,border-color] duration-200 ease-out hover:border-hairline-strong hover:shadow-[0_1px_2px_rgba(66,42,30,0.05),0_12px_28px_-20px_rgba(66,42,30,0.35)] has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-primary has-[a:focus-visible]:ring-offset-2 has-[a:focus-visible]:ring-offset-page motion-safe:hover:-translate-y-0.5",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={`guide-${card.id}`} className="flex items-center gap-2.5 text-heading-4 font-semibold text-ink">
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
            // The ::after covers the card, so the whole tile is the link; its name stays the title.
            // ::after가 카드 전체를 덮어 타일 전체가 링크가 된다. 링크 이름은 제목 그대로.
            <Link
              href={link}
              className="outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']"
            >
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
            <ul
              className={`flex flex-col gap-2 text-body-sm text-mocha ${
                card.wide ? "md:block md:columns-2 md:gap-7 md:[&>li]:mb-2 md:[&>li]:break-inside-avoid" : ""
              }`}
            >
              {card.points.map((point) => (
                <li key={point}>
                  <PointText text={point} />
                </li>
              ))}
            </ul>
          )}
          {card.callouts.map((callout) => (
            <Callout key={callout.text} callout={callout} />
          ))}
        </>
      )}
    </section>
  );
}

// 질문하기: labelled tips on the left, the [1] demo and the example chips in one tinted
// playground on the right, and the notes as one 2-column strip below (운하 improve.md,
// 2026-12-15). Phones stack all three.
// 질문하기: 왼쪽에 소제목 붙은 팁, 오른쪽에 [1] 체험과 예시 질문을 담은 옅은 놀이 패널
// 하나, 아래에 안내를 2칸 띠 하나로 (운하 improve.md, 2026-12-15). 휴대폰은 셋을 쌓는다.
function AskBody({ card, role }: { card: GuideCard; role: Role | null }) {
  return (
    <>
      <div className="flex flex-col gap-5 md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-start md:gap-7">
        {card.points.length > 0 && (
          <ul data-guide-tips="" className="flex flex-col gap-3.5">
            {card.points.map((point) => (
              <li key={point} className="flex flex-col gap-0.5">
                {card.labels?.[point] && (
                  <strong className="text-body-sm font-semibold text-ink">{card.labels[point]}</strong>
                )}
                <span className="text-body-sm text-mocha">{point}</span>
              </li>
            ))}
          </ul>
        )}
        <div
          data-guide-playground=""
          className="flex flex-col gap-4 rounded-xl border border-hairline bg-playground p-4 sm:p-5"
        >
          {card.demo === "citation" && <CitationDemo />}
          <TryQuestions member={role !== null && !isExecutive(role)} />
        </div>
      </div>
      {card.callouts.length > 0 && <CalloutStrip callouts={card.callouts} />}
    </>
  );
}

// Two quiet notes side by side under a hairline, split by a 1px rule; small icons, no boxes
// (운하 improve.md, 2026-12-15). The caution note keeps its alert icon and colour.
// 옅은 선 아래 두 안내를 나란히, 사이는 1px 선. 작은 아이콘, 상자 없음 (운하 improve.md,
// 2026-12-15). 주의 안내는 경고 아이콘과 색을 유지한다.
function CalloutStrip({ callouts }: { callouts: GuideCallout[] }) {
  return (
    <div
      data-guide-strip=""
      className={cn(
        "mt-1 grid grid-cols-1 divide-y divide-hairline border-t border-hairline",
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
              "flex gap-2 py-3 md:first:pl-0 md:last:pr-0",
              callouts.length > 1 && "md:px-5 md:pt-4 md:pb-0",
              caution ? "text-[#6B4513]" : "text-mocha",
            )}
          >
            <Icon aria-hidden className={cn("mt-px size-3.5 shrink-0", caution ? "text-[#B7701B]" : "text-taupe")} />
            <span className="text-caption">{callout.text}</span>
          </p>
        );
      })}
    </div>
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
        caution ? "border-[#C98A2E]/70 bg-[#FBF1DF] text-[#6B4513]" : "border-primary/40 bg-surface/70 text-mocha",
      )}
    >
      <Icon
        aria-hidden
        className={cn("shrink-0", caution ? "mt-0.5 size-4 text-[#B7701B]" : "mt-px size-3.5 text-taupe")}
      />
      {/* The size sits on the span: in cn() above, tailwind-merge would drop it as a colour.
          크기는 span에 둔다. 위 cn() 안에서는 tailwind-merge가 색으로 보고 지운다. */}
      <span className={caution ? "text-body-sm" : "text-caption"}>{callout.text}</span>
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
