// Curated notes editor API (ADR-036). Mirrors api/app/schemas/notes.py.
// 정리 노트 편집 API (ADR-036). api/app/schemas/notes.py와 같다.
export type NoteIndexStatus = "pending" | "done" | "failed";
export type NoteVersionKind = "save" | "create" | "restore" | "server_edit";

export interface NoteOut {
  doc_id: string;
  folder: string;
  name: string;
  semester: string;
  body: string;
  content_hash: string;
  restricted: boolean;
  saved_at: string | null;
  saved_by_name: string | null;
  index_status: NoteIndexStatus | null;
  // False on research notes (tea, coffee, equipment) unless the viewer is the owner.
  // 연구 노트(차·커피·다구)는 owner가 아니면 false.
  can_edit: boolean;
  can_restore: boolean;
  can_hide: boolean;
  can_see_hidden: boolean;
}

export interface NoteVersionSummary {
  version_id: string;
  saved_at: string;
  saved_by_name: string | null;
  kind: NoteVersionKind;
  restored_from: string | null;
  hidden: boolean;
}

export interface NoteVersionOut {
  version_id: string;
  saved_at: string;
  saved_by_name: string | null;
  kind: NoteVersionKind;
  semester: string;
  body: string;
}

export type NoteResult =
  | { ok: true; note: NoteOut }
  | { ok: false; conflict: boolean; message: string };
