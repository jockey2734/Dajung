"use client";

import { useMemo, useState } from "react";
import {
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

      <div className="flex flex-col gap-3">
        <label className="relative block">
          <span className="sr-only">안내 검색</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-taupe"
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
            placeholder="궁금한 기능을 검색해 보세요 (예: 메모리, 자정, 찻장)"
            className="h-11 w-full rounded-xl border border-hairline bg-canvas pr-10 pl-9 text-body-sm text-ink placeholder:text-taupe focus-visible:border-primary focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {searching && (
            <button
              type="button"
              aria-label="검색어 지우기"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-taupe hover:bg-surface hover:text-ink"
            >
              <X className="size-4" />
            </button>
          )}
        </label>

        {!searching && (
          <div role="group" aria-label="주제" className="flex gap-1.5 overflow-x-auto pb-1">
            {topicsFor(cards).map((value) => {
              const on = value === topic;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTopic(value)}
                  className={cn(
                    "shrink-0 rounded-full border px-3.5 py-1.5 text-body-sm transition-colors",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-hairline bg-canvas text-mocha hover:border-hairline-strong hover:text-ink",
                  )}
                >
                  {value === "all" ? "전체 보기" : TOPIC_LABELS[value]}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {shown.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {shown.map((card) => (
            <GuideCardView key={card.id} card={card} />
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-hairline-strong px-5 py-8 text-center text-body-sm text-taupe">
          &lsquo;{query.trim()}&rsquo;에 맞는 안내가 없습니다. 아래 문의처로 물어봐 주세요.
        </p>
      )}

      <section
        aria-labelledby="guide-support"
        className="flex flex-col gap-3 rounded-2xl border border-card-border bg-canvas p-5"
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
                "flex flex-col gap-2 rounded-2xl border p-4",
                mine ? "border-primary/40 bg-primary-soft" : "border-card-border bg-canvas",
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

function GuideCardView({ card }: { card: GuideCard }) {
  const Icon = CARD_ICONS[card.id] ?? TOPIC_ICONS[card.topic];
  const side = card.demo !== undefined || (card.wide === true && card.callouts.length > 0);
  return (
    <section
      aria-labelledby={`guide-${card.id}`}
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-card-border bg-canvas p-5 text-pretty",
        card.wide && "md:col-span-2",
      )}
    >
      <h2 id={`guide-${card.id}`} className="flex items-center gap-2 text-body-md font-semibold text-ink">
        <span
          aria-hidden
          className="flex size-7 items-center justify-center rounded-lg bg-primary-soft text-primary"
        >
          <Icon className="size-4" />
        </span>
        {card.title}
      </h2>
      {card.lead && <p className="text-body-sm text-taupe">{card.lead}</p>}
      <div className={cn("flex flex-col gap-3", side && "md:grid md:grid-cols-2 md:items-start md:gap-5")}>
      {card.points.length > 0 && (
        <ul
          className={cn(
            "flex list-disc flex-col gap-1.5 pl-5 text-body-sm text-ink marker:text-hairline-strong",
            card.wide && !side && "md:block md:columns-2 md:[&>li]:mb-1.5 md:[&>li]:break-inside-avoid",
          )}
        >
          {card.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
      {(card.demo || card.callouts.length > 0) && (
        <div className="flex flex-col gap-3">
          {card.demo === "citation" && <CitationDemo />}
          {card.callouts.map((callout) => (
            <Callout key={callout.text} callout={callout} />
          ))}
        </div>
      )}
      </div>
    </section>
  );
}

// A soft tinted box for rules worth noticing, Notion-style.
// 눈여겨볼 규칙을 담는 옅은 색 상자 (노션 스타일).
function Callout({ callout }: { callout: GuideCallout }) {
  const caution = callout.tone === "caution";
  const Icon = caution ? CircleAlert : Info;
  return (
    <p
      data-tone={callout.tone}
      className={cn(
        "flex rounded-xl border",
        caution
          ? "gap-2 border-[#EBCB9A] bg-[#FBF1DF] px-3.5 py-2.5 text-body-sm text-[#6B4513]"
          : "gap-1.5 border-hairline-soft bg-surface-soft/70 px-2.5 py-1.5 text-caption text-mocha",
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
