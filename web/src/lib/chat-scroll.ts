import type { ChatMessage } from "@/lib/chat-types";

// Marks a reader puts on an answer (👍/👎, “안 맞아요”). They change nothing at the
// bottom of the chat.
// 읽는 사람이 답에 다는 표시(👍/👎, “안 맞아요”). 채팅 맨 아래는 바꾸지 않는다.
const FEEDBACK_FIELDS = new Set<string>(["myFeedback", "citationFeedbackMarkers"]);

// True when `next` differs from `prev` only in those marks, so the chat should not
// jump to the bottom (2026-12-24: tapping 안 맞아요 on a phone scrolled the open source
// card away from the reader).
// `next`가 `prev`와 그 표시만 다르면 참. 이때 채팅은 맨 아래로 뛰지 않는다 (2026-12-24:
// 휴대폰에서 안 맞아요를 누르면 열린 출처 카드가 읽던 자리에서 스크롤로 밀려났다).
export function onlyFeedbackChanged(prev: ChatMessage[], next: ChatMessage[]): boolean {
  if (prev.length !== next.length) return false;
  return next.every((message, index) => {
    const before = prev[index];
    if (before === message) return true;
    const keys = new Set([...Object.keys(before), ...Object.keys(message)]);
    return [...keys].every(
      (key) =>
        FEEDBACK_FIELDS.has(key) ||
        Object.is(before[key as keyof ChatMessage], message[key as keyof ChatMessage]),
    );
  });
}
