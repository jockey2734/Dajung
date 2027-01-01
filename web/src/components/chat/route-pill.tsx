import { cn } from "@/lib/utils";

// api/app/graph/state.py Route enum values -> DESIGN.md route-pill tint + label.
// web_query and chat are routes since 운하 2027-01-02; "web"/"plain" are the
// names the same two answers were saved under before that, so older rows still
// carry them. Without entries here they would fall back to the misleading
// "되묻기" pill. No dedicated tokens in DESIGN.md yet, so they reuse the neutral
// unclear tint.
// web_query와 chat은 운하 2027-01-02부터 라우트다. "web"/"plain"은 그 전에 같은 두
// 답이 저장되던 이름이라 옛 행에 남아 있다. 여기 항목이 없으면 오해를 부르는
// "되묻기" 필로 떨어진다. DESIGN.md에 전용 토큰이 아직 없어 중립 unclear 색을
// 재사용한다.
const ROUTE_STYLES: Record<string, { label: string; bg: string; text: string }> = {
  knowledge_query: { label: "지식", bg: "bg-route-knowledge", text: "text-route-knowledge-ink" },
  handover_query: { label: "인수인계", bg: "bg-route-handover", text: "text-route-handover-ink" },
  // A file made for the answer (운하 2027-01-01); the neutral tint, like web/plain.
  // 답에 파일을 만든 경우 (운하 2027-01-01). web/plain처럼 중립 색을 쓴다.
  create_request: { label: "제작", bg: "bg-route-unclear", text: "text-route-unclear-ink" },
  web_query: { label: "웹 검색", bg: "bg-route-unclear", text: "text-route-unclear-ink" },
  chat: { label: "대화", bg: "bg-route-unclear", text: "text-route-unclear-ink" },
  unclear: { label: "되묻기", bg: "bg-route-unclear", text: "text-route-unclear-ink" },
  web: { label: "웹 검색", bg: "bg-route-unclear", text: "text-route-unclear-ink" },
  plain: { label: "일반 답변", bg: "bg-route-unclear", text: "text-route-unclear-ink" },
};

export function RoutePill({ route }: { route: string }) {
  const style = ROUTE_STYLES[route] ?? ROUTE_STYLES.unclear;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full px-2.5 py-1 text-micro-uppercase font-medium uppercase tracking-wide",
        style.bg,
        style.text,
      )}
    >
      {style.label}
    </span>
  );
}
