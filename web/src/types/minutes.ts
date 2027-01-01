// Mirrors api/app/schemas/minutes.py (ADR-048).
// api/app/schemas/minutes.py를 반영 (ADR-048).

export type MinutesKind = "regular" | "urgent" | "other";
export type MinutesStatus = "draft" | "final";

export interface Attendee {
  name: string;
  department: string | null;
  position: string | null;
}

export interface MinutesLine {
  text: string;
  // "memo:" and marks of memo lines (lib/minutes lineMark); null when no source was found
  // or this account may not see the source.
  // "memo:"와 메모 줄 표시값 (lib/minutes lineMark). 근거를 못 찾았거나 이 계정이 원문을
  // 볼 수 없으면 null.
  evidence: string | null;
  by_ai: boolean;
}

export interface MinutesTodo extends MinutesLine {
  department: string | null;
  // "2027-01-15" when a date is known, else the words as said.
  // 날짜를 알면 "2027-01-15", 아니면 말한 그대로.
  due: string | null;
  done: boolean;
}

export interface MinutesBody {
  content: MinutesLine[];
  todos: MinutesTodo[];
  etc: MinutesLine[];
}

export interface MinutesListItem {
  id: string;
  meeting_date: string;
  semester: string;
  kind: MinutesKind;
  title: string;
  status: MinutesStatus;
  attendee_count: number;
  todo_total: number;
  todo_done: number;
  updated_at: string;
}

// What one version of the minutes holds.
// 회의록 한 판에 담기는 것.
export interface MinutesState {
  meeting_date: string;
  kind: MinutesKind;
  title: string;
  agenda: string[];
  attendees: Attendee[];
  body: MinutesBody;
}

export interface MinutesOut extends MinutesState {
  id: string;
  semester: string;
  status: MinutesStatus;
  version: number;
  saved_at: string;
  saved_by_name: string | null;
  created_at: string;
  updated_at: string;
  can_see_source: boolean;
  // Set once confirmed; final_outdated means it was edited after that.
  // 확정하면 정해진다. final_outdated는 그 뒤에 고쳤다는 뜻.
  finalized_at: string | null;
  final_outdated: boolean;
  index_status: "pending" | "done" | "failed" | null;
  memo: string | null;
  memo_rev: string | null;
}

export interface MinutesDraftState {
  status: "idle" | "running" | "done" | "failed";
  message: string | null;
}

export interface MinutesVersionSummary {
  version: number;
  saved_at: string;
  saved_by_name: string | null;
  current: boolean;
}

export interface MinutesVersionOut extends MinutesState {
  version: number;
  saved_at: string;
  saved_by_name: string | null;
}

export interface RosterMember {
  name: string;
  department: string;
  position: string | null;
}

export interface MinutesRoster {
  semester: string;
  can_write: boolean;
  members: RosterMember[];
}
