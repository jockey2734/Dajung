// Mirrors api/app/schemas/admin_chats.py (owner-only chat viewer, 2026-12-10).
// api/app/schemas/admin_chats.py를 그대로 반영 (운영자 전용 대화 보기, 2026-12-10).
import type { Role } from "@/types/admin";
import type { FeedbackCitationOut } from "@/types/admin-feedback";

export interface ChatSummaryOut {
  id: string;
  title: string;
  status: string;
  message_count: number;
  created_at: string;
  last_message_at: string | null;
  user: { id: string; name: string; nickname: string | null; role: Role };
}

export interface ChatListOut {
  items: ChatSummaryOut[];
  total: number;
}

export interface ChatMessageOut {
  id: string;
  role: string;
  content: string;
  status: string;
  created_at: string;
  route: string | null;
  backend: string | null;
  model: string | null;
  sources: string[];
  // Missing from an API older than PR #210.
  // PR #210 이전 API에는 없다.
  citations?: FeedbackCitationOut[];
  attachments: string[];
  rating: -1 | 1 | null;
  rating_comment: string | null;
}

export interface ChatDetailOut {
  chat: ChatSummaryOut;
  messages: ChatMessageOut[];
}
