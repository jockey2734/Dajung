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
}

export interface FeedbackListOut {
  items: FeedbackItemOut[];
  total: number;
  thumbs_up: number;
  thumbs_down: number;
}
