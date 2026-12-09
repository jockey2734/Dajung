import facts from "@/content/tea-facts.json";
import type { PantryListResponse } from "@/types/pantry";

// Cards shown while a chat answer is being prepared: tea/coffee facts, usage
// tips and a pantry warning. Facts are hand-written with a source each; a fact
// flagged `check` stays out of the deck until a reviewer confirms it.
// 채팅 답변을 기다리는 동안 보여 줄 카드: 차·커피 상식, 사용 팁, 찻장 알림.
// 상식은 출처를 단 손글씨 목록이고, `check` 표시된 상식은 검토가 끝날 때까지
// 덱에서 뺀다.

export type FactTopic = "tea" | "coffee";

export interface TeaFact {
  topic: FactTopic;
  text: string;
  source: string;
  check?: boolean;
}

export type WaitCardKind = FactTopic | "tip" | "pantry";

export interface WaitCard {
  kind: WaitCardKind;
  text: string;
}

export const TEA_FACTS: readonly TeaFact[] = facts as TeaFact[];

export const USAGE_TIPS: readonly string[] = [
  "학기를 붙여 물으면 더 정확해요. 예: \"25-2 MT 예산\"",
  "인수인계가 궁금하면 부서 이름을 넣어 물어보세요. 예: \"총무부 인수인계 핵심\"",
  "답변 속 [1] 같은 번호에 마우스를 올리거나 누르면 근거 자료를 볼 수 있어요.",
  "답변 아래 좋아요·싫어요 버튼으로 답이 도움이 됐는지 알려 주세요.",
  "주제가 바뀌면 새 채팅을 열어 주세요. 이전 대화가 섞이지 않아 답이 더 깔끔해요.",
  "지난 대화는 채팅 목록에서 다시 열 수 있어요.",
  "파일을 채팅창에 끌어다 놓으면 질문에 첨부할 수 있어요.",
  "찻장에 커피 용량을 적어 두면, 남은 양이 기준 아래로 내려갈 때 알려 드려요.",
];

export const WAIT_CARD_HEADINGS: Record<WaitCardKind, string> = {
  tea: "차 이야기",
  coffee: "커피 이야기",
  tip: "사용 팁",
  pantry: "찻장 알림",
};

// One usage tip after this many facts.
// 상식 이만큼마다 사용 팁 하나.
const FACTS_PER_TIP = 4;

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function buildDeck(random: () => number = Math.random): WaitCard[] {
  const shownFacts = shuffle(
    TEA_FACTS.filter((f) => !f.check),
    random,
  );
  const tips = shuffle(USAGE_TIPS, random);
  const deck: WaitCard[] = [];
  let nextTip = 0;
  shownFacts.forEach((fact, i) => {
    deck.push({ kind: fact.topic, text: fact.text });
    if ((i + 1) % FACTS_PER_TIP === 0 && nextTip < tips.length) {
      deck.push({ kind: "tip", text: tips[nextTip++] });
    }
  });
  // Tips left over by a short fact list go at the end.
  // 상식이 모자라 남은 팁은 끝에 붙인다.
  for (const tip of tips.slice(nextTip)) deck.push({ kind: "tip", text: tip });
  return deck;
}

// Warn only when some coffee actually has a weight: an empty or unweighed
// pantry also reports alert=true with 0g, which would be a false alarm.
// 무게가 적힌 커피가 있을 때만 알린다: 비었거나 무게 없는 찻장도 alert=true·0g로
// 오는데, 그건 헛경보다.
export function pantryCard(res: PantryListResponse | null | undefined): WaitCard | null {
  if (!res?.coffee_alert.alert) return null;
  const weighed = res.items.some((item) => item.kind === "coffee" && item.capacity_g !== null);
  if (!weighed) return null;
  const { total_estimated_g, threshold_g } = res.coffee_alert;
  return {
    kind: "pantry",
    text: `커피가 약 ${total_estimated_g}g 남았어요 (기준 ${threshold_g}g). 채울 때가 됐어요.`,
  };
}

export function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}초`;
  return `${Math.floor(seconds / 60)}분 ${seconds % 60}초`;
}
