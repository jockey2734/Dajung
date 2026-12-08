import Image from "next/image";
import { cn } from "@/lib/utils";

// DESIGN.md `empty-state` (line 667) + `card-route-*` (line 601): chat's
// first-entry brand surface. Route keys/tints mirror route-pill.tsx exactly
// (api/app/graph/state.py Route enum values).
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

// Normal members get general-knowledge answers only (ADR-034): no handover or
// club-intro cards, which would come back without the club's material.
// 일반 부원은 일반 지식 답만 받는다 (ADR-034): 인수인계·동아리 소개 카드는 동아리
// 자료 없이 답하게 되므로 뺀다.
const MEMBER_EXAMPLES: ExampleQuestion[] = [
  { route: "knowledge_query", text: "녹차는 몇 도 물에 우려요?" },
  { route: "knowledge_query", text: "홍차와 녹차는 뭐가 달라요?" },
];

const ROUTE_CARD_STYLES: Record<ExampleQuestion["route"], { bg: string; text: string }> = {
  knowledge_query: { bg: "bg-route-knowledge", text: "text-route-knowledge-ink" },
  handover_query: { bg: "bg-route-handover", text: "text-route-handover-ink" },
  unclear: { bg: "bg-route-unclear", text: "text-route-unclear-ink" },
};

export function ChatEmptyState({
  show,
  member = false,
  onPickExample,
}: {
  show: boolean;
  member?: boolean;
  onPickExample: (text: string) => void;
}) {
  if (!show) return null;
  const examples = member ? MEMBER_EXAMPLES : EXAMPLES;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 rounded-lg bg-cream px-6 py-10 text-center">
      {/* unoptimized — see top-bar.tsx: no sharp in the standalone image, and
          this fixed-size source needs no transform. */}
      {/* unoptimized — top-bar.tsx 참고: standalone 이미지에 sharp 없고, 고정
          크기 원본이라 변환이 불필요. */}
      <Image src="/icons/mascot-192.png" alt="다정 마스코트" width={48} height={48} unoptimized />
      <p className="text-body text-taupe">
        {member
          ? "일반 부원 계정은 동아리 자료 없이 일반 지식으로 답해요. 차에 관해 무엇이든 물어보세요."
          : "다정 AI에게 지식·인수인계·찻장 관련 질문을 해보세요."}
      </p>
      <div
        className={cn(
          "grid w-full max-w-2xl gap-3",
          examples.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2",
        )}
      >
        {examples.map((example) => {
          const style = ROUTE_CARD_STYLES[example.route];
          return (
            <button
              key={example.text}
              type="button"
              onClick={() => onPickExample(example.text)}
              className={cn(
                "rounded-lg p-4 text-left text-body-sm transition-opacity hover:opacity-90",
                style.bg,
                style.text,
              )}
            >
              {example.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
