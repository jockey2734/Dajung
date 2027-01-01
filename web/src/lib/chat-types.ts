import type { CreatedFile } from "@/lib/created-file";
import type { Citation, DocCitation, WebCitation } from "@/lib/sse-parser";

export type { Citation, DocCitation, WebCitation };

// Explicit-consent fallback modes for the offer buttons (webapp-spec S26/S27).
// "rag" is the request default, so it never needs sending from here.
// 제안 버튼의 명시적 동의 폴백 모드 (webapp-spec S26/S27). "rag"는 요청
// 기본값이라 여기서 보낼 일이 없다.
export type FallbackMode = "web" | "plain";

// Server status stages of a turn, in order (api jobs/answer_turn.py
// _STATUS_LABELS). A turn started by an offer button shows one fixed label
// instead of these steps.
// 턴의 서버 status 단계, 순서대로 (api jobs/answer_turn.py _STATUS_LABELS).
// 제안 버튼으로 시작한 턴은 이 단계 대신 고정 라벨 하나를 보여 준다.
export const RAG_STAGES = ["routing", "retrieving", "generating"] as const;
export type RagStage = (typeof RAG_STAGES)[number];

export function isRagStage(value: string): value is RagStage {
  return (RAG_STAGES as readonly string[]).includes(value);
}

// Same labels the api streams with each stage; used when a page restores an answer
// still being written from its saved stage.
// api가 단계마다 보내는 것과 같은 라벨. 작성 중인 답을 저장된 단계로 복원할 때 쓴다.
export const STAGE_LABELS: Record<RagStage, string> = {
  routing: "질문을 분류하고 있어요",
  retrieving: "자료를 검색하고 있어요",
  generating: "답변을 정리하고 있어요",
};

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  // "streaming": tokens still arriving. "error": SSE `error` event replaced
  // this turn's bubble with an error card (webapp-spec S4).
  // "streaming": 토큰 수신 중. "error": SSE `error` 이벤트로 이 턴의 말풍선이
  // 에러 카드로 교체됨 (webapp-spec S4).
  status: "streaming" | "done" | "error";
  route?: string;
  citations?: Citation[];
  errorMessage?: string;
  // Assistant messages only — the paired user question, kept for onRetry.
  // Attachments already sent can't be reattached (uploads.py rejects an
  // Attachment once its message_id is set), so retry resends text only.
  // assistant 메시지 전용 — onRetry용으로 보관하는 짝지어진 질문. 이미 전송된
  // 첨부는 재첨부 불가(uploads.py가 message_id 설정된 Attachment를 거부)해,
  // retry는 텍스트만 재전송한다.
  retryQuery?: string;
  // Current user's 👍/👎 on this assistant message (webapp-spec S14). null =
  // no feedback yet; undefined only until the first session load/refresh.
  // 이 어시스턴트 메시지에 대한 현재 사용자의 👍/👎 (webapp-spec S14). null =
  // 아직 피드백 없음, undefined는 최초 세션 로드/새로고침 전까지만.
  myFeedback?: -1 | 1 | null;
  // Markers of this answer's document citations that I marked “안 맞아요”.
  // 내가 “안 맞아요”로 표시한 이 답의 문서 인용 marker.
  citationFeedbackMarkers?: number[];
  // done.offer from the live stream (webapp-spec S27) — set only on the turn
  // that just streamed, never restored from session metadata (buttons are
  // live-stream-only; after a reload the user re-asks).
  // 라이브 스트림의 done.offer (webapp-spec S27) — 방금 스트리밍된 턴에만
  // 설정되고 세션 metadata에서 복원하지 않는다 (버튼은 라이브 스트림 전용,
  // 새로고침 후엔 재질문).
  offer?: string;
  // True once either offer button was clicked — keeps both disabled.
  // 제안 버튼 중 하나를 클릭한 뒤 true — 두 버튼 모두 비활성 유지.
  offerConsumed?: boolean;
  // The file made for this answer, when it was a create request (운하 2027-01-01).
  // 제작 요청이었을 때 이 답에 만들어진 파일 (운하 2027-01-01).
  createdFile?: CreatedFile;
  // Millisecond-precision ISO 8601 — `MessageOut.created_at` re-serialized for
  // loaded rows, client clock for a just-streamed turn (webapp-spec S29).
  // Undefined only when the server value failed to parse; nothing renders then.
  // 밀리초 정밀도 ISO 8601 — 로드된 행은 `MessageOut.created_at` 재직렬화, 방금
  // 스트리밍된 턴은 클라이언트 시각 (webapp-spec S29). 서버 값 해석 실패 시에만
  // undefined이며 그땐 아무것도 렌더하지 않는다.
  createdAt?: string;
  // End of the paid window when Claude wrote this answer (ADR-033).
  // Claude가 이 답을 썼을 때 유료 창이 끝나는 시각 (ADR-033).
  paidUntil?: string;
  // Follow-up question chips for this answer (운하 결정 2026-12-19).
  // 이 답의 후속 질문 칩 (운하 결정 2026-12-19).
  followUps?: string[];
  // Shared files named in the notes this answer cites, 집행부 and up (운하 2027-01-01).
  // 이 답이 인용한 노트에 이름이 적힌 공유 파일, 집행부 이상 (운하 2027-01-01).
  sharedFileIds?: string[];
}

// A just-streamed message carries a client-only turn id (see nextTurnId in
// use-chat-stream.ts) until the post-`done` session refresh swaps in the
// real DB id. Feedback needs the real id, so gate the buttons on this.
// 방금 스트리밍된 메시지는 `done` 후 세션 새로고침이 실제 DB id로 바꿔주기
// 전까지 클라이언트 전용 턴 id를 가진다(use-chat-stream.ts의 nextTurnId 참고).
// 피드백은 실제 id가 필요하므로 버튼 노출을 이걸로 막는다.
export function isPersistedMessageId(id: string): boolean {
  return !id.startsWith("turn-");
}

// A message that can be picked for an export: saved (real id), with text, and either
// my question or a finished answer. Mirrors the api's is_exportable (운하 2027-01-01).
// 내보내기에 고를 수 있는 메시지: 저장됐고(실제 id) 글이 있으며, 내 질문이거나 끝난 답.
// api의 is_exportable과 같은 규칙이다 (운하 2027-01-01).
export function isPickableMessage(message: ChatMessage): boolean {
  if (!isPersistedMessageId(message.id) || message.content.trim() === "") return false;
  return message.role === "user" || message.status === "done";
}

// The picked messages and the toggle, handed to MessageList while picking.
// 고르는 동안 MessageList에 내려 주는 고른 메시지와 켜고 끄기.
export interface MessagePickControls {
  picked: ReadonlySet<string>;
  onToggle: (messageId: string) => void;
}

// Per-citation “안 맞아요” state passed down to badges and source chips.
// 배지와 출처 칩에 내려 주는 인용별 “안 맞아요” 상태.
export interface CitationFeedbackControls {
  marked: number[];
  onToggle: (marker: number) => void;
}

export interface AttachmentChip {
  id: string;
  name: string;
  chars: number;
  parseStatus: "parsed" | "failed";
}

export interface SessionSummary {
  id: string;
  title: string;
  lastMessageAt: string | null;
  messageCount: number;
  // An answer in this chat is still being written (server keeps going without the page).
  // 이 대화의 답을 아직 쓰는 중 (화면이 없어도 서버는 계속 쓴다).
  answering?: boolean;
}
