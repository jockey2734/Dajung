import Image from "next/image";
import { KeyRound, Leaf, Users, type LucideIcon } from "lucide-react";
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

export function ChatEmptyState({ member = false }: { member?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      {/* unoptimized — see top-bar.tsx: no sharp in the standalone image. The
          512px source keeps the mascot sharp at 120px; its cream background
          matches the page, so it needs no cut-out. */}
      {/* unoptimized — top-bar.tsx 참고: standalone 이미지에 sharp 없음. 512px 원본이라
          120px에서도 선명하고, 배경이 페이지와 같은 크림색이라 따로 오려낼 필요가 없다. */}
      {/* Dark (운하 brief, 2026-12-16): the PNG's cream square would glare on walnut, so it
          becomes a rounded, slightly dimmed tile. Light mode is unchanged.
          어둠 (운하 브리프, 2026-12-16): PNG의 크림 사각형이 호두색 위에서 눈부시므로 둥글고
          살짝 어두운 타일이 된다. 밝은 모드는 그대로. */}
      <Image
        src="/icons/mascot-512.png"
        alt="다정 마스코트"
        width={120}
        height={120}
        unoptimized
        className="size-20 sm:size-[120px] dark:rounded-[22px] dark:brightness-[0.86]"
      />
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
    <div className="flex w-full flex-col gap-2">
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
