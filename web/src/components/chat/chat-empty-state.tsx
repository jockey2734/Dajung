"use client";

import { KeyRound, Leaf, Users, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { MascotMedallion } from "@/components/scene/mascot-medallion";
import { TeaLeaf, useSceneTilt, type Leaf as SceneLeaf } from "@/components/scene/tea-depth-scene";
import { cn } from "@/lib/utils";

// DESIGN.md `empty-state` (line 667) + `card-route-*` (line 601): chat's
// first-entry brand surface. Route keys/tints mirror route-pill.tsx exactly
// (api/app/graph/state.py Route enum values). The page lays it out around the
// composer: ChatEmptyState above, ChatExampleList below (chat/page.tsx).
// DESIGN.md `empty-state`·`card-route-*`: 채팅 첫 화면. 페이지가 입력창을 가운데에
// 두고 위에 ChatEmptyState, 아래에 ChatExampleList를 놓는다 (chat/page.tsx).
interface ExampleQuestion {
  route: "knowledge_query" | "handover_query" | "unclear";
  text: string;
}

// Each example must be answerable from the club's own material: a card that ends
// in "관련 자료를 찾지 못했습니다" is the first thing a new user sees. Checked live
// on 2026-12-05 (router + search + rerank, member permissions): top rerank scores
// 0.981 / 0.602 / 0.999, all above the 0.2 cutoff. The old espresso-grinder card
// scored 0.003 because no material covers it. Re-check after a big re-ingest.
// 예시마다 동아리 자료로 답할 수 있어야 한다: "관련 자료를 찾지 못했습니다"로 끝나는
// 카드가 새 사용자의 첫 화면이 된다. 2026-12-05 라이브 확인(라우터+검색+리랭크, 일반
// 회원 권한): 최고 리랭크 점수 0.981 / 0.602 / 0.999, 모두 0.2 컷 위. 예전 에스프레소
// 그라인더 카드는 다룬 자료가 없어 0.003이었다. 큰 재적재 뒤에는 다시 확인한다.
const EXAMPLES: ExampleQuestion[] = [
  { route: "knowledge_query", text: "녹차는 몇 도 물에 우려요?" },
  { route: "handover_query", text: "총무 인수인계 때 계좌·비품 뭘 넘겨야 해요?" },
  { route: "unclear", text: "다정은 어떤 동아리예요?" },
];

// Normal members search only the curated tea/coffee/equipment notes and the short
// club-basics note (ADR-034 amendment, 2026-12-09·12): no handover or club-intro cards.
// 일반 부원은 차·커피·도구 정리 노트와 짧은 동아리 기본 정보만 검색한다 (ADR-034 개정,
// 2026-12-09·12): 인수인계·동아리 소개 카드는 뺀다.
const MEMBER_EXAMPLES: ExampleQuestion[] = [
  { route: "knowledge_query", text: "녹차는 몇 도 물에 우려요?" },
  { route: "knowledge_query", text: "홍차와 녹차는 뭐가 달라요?" },
];

// The example questions as plain text, for the guide's "try it" pills (운하 2026-12-15):
// the same checked list, so a tried question has material behind it.
// 예시 질문 글만 — 이용 안내의 "해 보기" 알약용 (운하 2026-12-15). 확인을 거친 같은
// 목록이라 눌러 본 질문에 자료가 있다.
export function exampleQuestions(member: boolean): string[] {
  return (member ? MEMBER_EXAMPLES : EXAMPLES).map((example) => example.text);
}

// Each example row shows a topic word and a symbol in its route tint, so the
// three read as different kinds of question at a glance.
// 예시 줄마다 라우트 색으로 주제 말과 기호를 붙여, 세 질문의 종류가 한눈에 갈린다.
const ROUTE_ROW_STYLES: Record<
  ExampleQuestion["route"],
  { bg: string; text: string; label: string; icon: LucideIcon }
> = {
  knowledge_query: {
    bg: "bg-route-knowledge",
    text: "text-route-knowledge-ink",
    label: "차 지식",
    icon: Leaf,
  },
  handover_query: {
    bg: "bg-route-handover",
    text: "text-route-handover-ink",
    label: "인수인계",
    icon: KeyRound,
  },
  unclear: { bg: "bg-route-unclear", text: "text-route-unclear-ink", label: "동아리", icon: Users },
};

// The new-chat medallion turns less than the welcome one: this screen comes back on
// every new chat, so it stays quiet.
// 새 채팅 메달은 첫 화면보다 덜 돈다. 새 채팅마다 다시 나오는 화면이라 조용히 둔다.
const CHAT_TILT = { y: 4, x: 3 };

// Three rings, each larger, fainter and a beat later than the one inside it. Sizes are
// shares of the ripple layer, which is three medallions wide.
// 고리 셋. 바깥 고리일수록 크고 옅고 조금 늦게 퍼진다. 크기는 메달 세 개 너비인 물결 층에
// 대한 비율.
const RIPPLE_RINGS = [
  { size: "size-[50%]", tone: "border-scene-ripple", delay: "[animation-delay:0s]" },
  { size: "size-[68%]", tone: "border-scene-ripple/70", delay: "[animation-delay:0.35s]" },
  { size: "size-[88%]", tone: "border-scene-ripple/45", delay: "[animation-delay:0.7s]" },
] as const;

// Three small leaves floating just in front of the medallion, clear of the heading.
// 메달 바로 앞에 뜬 작은 찻잎 셋. 제목을 비켜 둔다.
const MEDALLION_LEAVES: readonly SceneLeaf[] = [
  { left: "-42%", top: "54%", size: 22, rotate: -30, tone: "green" },
  { left: "120%", top: "2%", size: 18, rotate: 40, tone: "aged" },
  { left: "112%", top: "70%", size: 16, rotate: 150, tone: "green" },
];

/**
 * The new-chat medallion (운하 brief, 2026-12-23): the mascot in the welcome page's
 * gold-rimmed medallion, with tea ripples behind it and a few leaves in front — a new
 * chat is a fresh cup. With a mouse the rings spread out once when the screen opens
 * and the little scene turns toward the cursor; a focused text field, touch screens
 * and reduced motion keep it flat and still. Rings and leaves are decoration only.
 *
 * 새 채팅 메달 (운하 브리프, 2026-12-23): 첫 화면의 금테 메달 속 마스코트, 뒤에는 찻물
 * 물결, 앞에는 찻잎 몇 장 — 새 채팅은 새 찻잔이다. 마우스를 쓰면 화면이 열릴 때 고리가
 * 한 번 퍼지고 작은 장면이 커서 쪽으로 돈다. 입력칸 초점·터치 화면·동작 줄이기에서는
 * 평평하고 멈춰 있다. 고리와 찻잎은 꾸밈일 뿐이다.
 */
function NewChatMedallion() {
  const { tilts, rotateX, rotateY } = useSceneTilt(CHAT_TILT);
  return (
    <div className="[perspective:800px]">
      <motion.div
        data-chat-scene
        className="relative [transform-style:preserve-3d]"
        style={tilts ? { rotateX, rotateY } : undefined}
      >
        {/* A layer three medallions wide, centred on it (a mask clips everything outside
            its own box). The rings fade out downward so they never cross the heading.
            메달 세 개 너비의 층을 메달 가운데에 둔다 (마스크는 자기 상자 밖을 모두 자른다).
            고리는 아래로 갈수록 사라져 제목 글자를 가로지르지 않는다. */}
        <div
          aria-hidden
          data-ripple
          className="pointer-events-none absolute top-1/2 left-1/2 size-[300%] -translate-x-1/2 -translate-y-1/2 [mask-image:linear-gradient(to_bottom,black_46%,transparent_66%)] [transform:translateZ(-60px)]"
        >
          {RIPPLE_RINGS.map((ring) => (
            <span
              key={ring.size}
              data-ripple-ring
              className={cn(
                "absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px]",
                ring.size,
                ring.tone,
                "motion-safe:pointer-fine:animate-ripple-spread",
                ring.delay,
              )}
            />
          ))}
        </div>
        <MascotMedallion className="size-20 sm:size-[120px]" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 [transform:translateZ(30px)]"
        >
          {MEDALLION_LEAVES.map((leaf) => (
            <TeaLeaf key={`${leaf.left}-${leaf.top}`} leaf={leaf} />
          ))}
        </div>
      </motion.div>
    </div>
  );
}

export function ChatEmptyState({ member = false }: { member?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <NewChatMedallion />
      <h1 className="text-heading-2 text-ink sm:text-heading-1">오늘은 무엇이 궁금하세요?</h1>
      <p className="text-body text-mocha">
        {member
          ? "일반 부원 계정은 동아리의 차·커피·도구 정리 자료와 동아리 기본 정보로 답해요. 차에 관해 무엇이든 물어보세요."
          : // Chat never reads the pantry (inventory search is MVP3), so the hint
            // must not promise 찻장 answers.
            // 채팅은 찻장을 읽지 않으므로(재고 검색은 MVP3) 찻장 답을 약속하지 않는다.
            "다정 AI에게 지식·인수인계·커피·차 등에 관해 질문을 해보세요."}
      </p>
    </div>
  );
}

export function ChatExampleList({
  member = false,
  onPickExample,
}: {
  member?: boolean;
  onPickExample: (text: string) => void;
}) {
  const examples = member ? MEMBER_EXAMPLES : EXAMPLES;
  // A vertical list: a long question stays on one line instead of wrapping in a
  // narrow column.
  // 세로 목록: 긴 질문도 좁은 칸에서 줄바꿈되지 않고 한 줄에 들어간다.
  return (
    <div data-tutorial="ask examples" className="flex w-full flex-col gap-2">
      {examples.map((example) => {
        const style = ROUTE_ROW_STYLES[example.route];
        const Icon = style.icon;
        return (
          <button
            key={example.text}
            type="button"
            onClick={() => onPickExample(example.text)}
            className={cn(
              "flex min-h-11 w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-body-sm transition-opacity hover:opacity-90",
              style.bg,
              style.text,
            )}
          >
            <span className="flex w-24 shrink-0 items-center gap-1.5 text-caption-bold">
              <Icon aria-hidden className="size-4" />
              {style.label}
            </span>
            <span>{example.text}</span>
          </button>
        );
      })}
    </div>
  );
}
