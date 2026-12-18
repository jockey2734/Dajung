// Mirrors api/app/schemas/admin_feedback.py (owner-only feedback viewer, 2026-12-10).
// api/app/schemas/admin_feedback.py를 그대로 반영 (운영자 전용 피드백 보기, 2026-12-10).
import type { Role } from "@/types/admin";

export type FeedbackFilter = "down" | "up" | "all";

export interface FeedbackItemOut {
  id: string;
  rating: -1 | 1;
  comment: string | null;
  rated_at: string;
  rater: { id: string; name: string; nickname: string | null; role: Role };
  session_id: string;
  message_id: string;
  question: string | null;
  answer: string;
  answer_status: string;
  answered_at: string;
  route: string | null;
  backend: string | null;
  model: string | null;
  sources: string[];
  // Optional until the API from 2026-12-13 is live.
  // 2026-12-13 API가 배포되기 전까지는 없을 수 있다.
  citations?: FeedbackCitationOut[];
  resolved_at?: string | null;
}

// A citation as the chat stored it; web ones have no marker.
// 채팅이 저장한 그대로의 인용. 웹 인용은 marker가 없다.
export interface FeedbackCitationOut {
  kind: "doc" | "web";
  marker: number | null;
  source_file: string | null;
  locator: string | null;
  category: string | null;
  semester: string | null;
  snippet: string | null;
  title: string | null;
  url: string | null;
}

export interface FeedbackListOut {
  items: FeedbackItemOut[];
  total: number;
  thumbs_up: number;
  thumbs_down: number;
  // 👎 not yet marked as dealt with (2026-12-13).
  // 아직 처리 표시가 없는 👎 (2026-12-13).
  unresolved_down?: number;
}

// One “안 맞아요” mark on a document citation, with the answer context.
// 문서 인용에 대한 “안 맞아요” 표시 하나와 답 맥락.
export interface CitationFeedbackEntryOut {
  id: string;
  marker: number;
  source_file: string;
  locator: string | null;
  category: string | null;
  semester: string | null;
  snippet: string | null;
  marked_at: string;
  rater: { id: string; name: string; nickname: string | null; role: Role };
  session_id: string;
  message_id: string;
  question: string | null;
  answer: string;
}

export interface CitationFeedbackGroupOut {
  source_file: string;
  count: number;
  entries: CitationFeedbackEntryOut[];
}

export interface CitationFeedbackListOut {
  groups: CitationFeedbackGroupOut[];
  total: number;
}
