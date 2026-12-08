// Current-info page API (ADR-035). Mirrors api/app/schemas/info.py.
// 현재 정보 페이지 API (ADR-035). api/app/schemas/info.py와 같다.
export type IndexStatus = "pending" | "done" | "failed";

export interface InfoSection {
  title: string;
  body: string;
  changed_on: string | null;
}

export interface InfoOut {
  version_id: string | null;
  seq: number | null;
  sections: InfoSection[];
  saved_at: string | null;
  saved_by_name: string | null;
  index_status: IndexStatus | null;
  can_restore: boolean;
}

export interface InfoSectionIn {
  title: string;
  body: string;
}

export interface InfoVersionSummary {
  version_id: string;
  seq: number;
  saved_at: string;
  saved_by_name: string | null;
  titles: string[];
  restored_from: string | null;
}

export interface InfoVersionOut {
  version_id: string;
  seq: number;
  saved_at: string;
  saved_by_name: string | null;
  sections: InfoSection[];
  restored_from: string | null;
}

export type SaveResult = { ok: true; info: InfoOut } | { ok: false; conflict: boolean; message: string };
