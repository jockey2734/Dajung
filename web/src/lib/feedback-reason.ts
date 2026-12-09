// Why an answer got 👎, stored in the feedback comment as "[틀린 정보, 오래된 정보] 메모"
// so the owner's 피드백 tab can show the picks as chips (2026-12-10). The text stays
// readable on its own, so no new column is needed.
// 답이 👎를 받은 이유. 피드백 comment에 "[틀린 정보, 오래된 정보] 메모"로 저장해
// 운영자 피드백 탭이 고른 것을 칩으로 보인다 (2026-12-10). 글만으로도 읽히므로 새 칸이
// 필요 없다.
export const FEEDBACK_REASONS = [
  "틀린 정보",
  "오래된 정보",
  "근거 자료 없음",
  "질문을 잘못 이해",
  "기타",
] as const;

export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

// Matches the API cap (FEEDBACK_COMMENT_MAX).
// API 한도(FEEDBACK_COMMENT_MAX)와 같다.
export const FEEDBACK_COMMENT_MAX = 500;

export function formatReason(picks: readonly string[], note: string): string | null {
  const text = note.trim();
  const head = picks.length > 0 ? `[${picks.join(", ")}]` : "";
  const comment = [head, text].filter(Boolean).join(" ");
  return comment ? comment.slice(0, FEEDBACK_COMMENT_MAX) : null;
}

export function parseReason(comment: string | null): { picks: string[]; note: string } {
  if (!comment) return { picks: [], note: "" };
  const match = /^\[([^\]]*)\]\s*([\s\S]*)$/.exec(comment);
  if (!match) return { picks: [], note: comment };
  const picks = match[1]
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return { picks, note: match[2].trim() };
}
