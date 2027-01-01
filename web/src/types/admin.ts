// Mirrors api/app/schemas/admin.py + admin_accounts.py exactly (S18/S19).
// api/app/schemas/admin.py + admin_accounts.py를 그대로 반영 (S18/S19).

// owner 운영자 · president 회장 · staff 집행부 · member 일반 부원 (ADR-034).
export type Role = "owner" | "president" | "staff" | "member";

export interface AdminUserOut {
  id: string;
  name: string;
  nickname: string | null;
  email: string;
  title: string | null;
  role: Role;
  status: "active" | "suspended" | "deleted";
  expires_at: string | null;
  last_seen_at: string | null;
  must_change_password: boolean;
  // Members only: may edit the 찻장 (ADR-034).
  // 일반 부원 전용: 찻장 편집 가능 (ADR-034).
  can_edit_pantry: boolean;
}

// Fields PATCH /admin/users/{id} accepts; `name` is owner-only (API 403 otherwise).
// PATCH /admin/users/{id}가 받는 필드. `name`은 owner 전용 (그 밖은 API 403).
export interface AdminUserPatch {
  expires_at?: string | null;
  status?: "active" | "suspended";
  title?: string | null;
  name?: string;
  can_edit_pantry?: boolean;
}

export interface PresidentUserOut {
  id: string;
  email: string;
  name: string;
  role: Role;
  title: string | null;
  expires_at: string | null;
}

export interface PresidentTransferOut {
  id: string;
  from_user: PresidentUserOut | null;
  to_user: PresidentUserOut;
  actor: PresidentUserOut;
  note: string | null;
  created_at: string;
}

export interface TemporaryPasswordOut {
  user_id: string;
  temporary_password: string;
}

// S19 backend renders status in Korean already — the FE maps colors only.
// S19 백엔드가 상태를 한국어로 반환 — FE는 색만 입힌다.
// A code signs people up as 집행부 or 일반 부원 (ADR-034).
// 통과번호는 집행부 또는 일반 부원으로 가입시킨다 (ADR-034).
export type InvitationRole = "staff" | "member";

export interface InvitationOut {
  id: string;
  role: InvitationRole;
  note: string | null;
  expires_at: string;
  status: "활성" | "만료" | "사용됨";
  used_at: string | null;
  // Accounts that signed up with this code — codes are reusable until they expire.
  // 이 코드로 가입한 계정 수 — 코드는 만료 전까지 재사용된다.
  signups: number;
  // Who signed up, oldest first, deleted accounts left out (2026-12-13). Optional
  // until the API with it is live.
  // 가입한 계정, 먼저 가입한 순, 삭제 계정 제외 (2026-12-13). 이 필드가 있는 API가
  // 배포되기 전까지는 없을 수 있다.
  signup_names?: { name: string; nickname: string | null }[];
}

export interface InvitationCreatedOut {
  id: string;
  code: string;
  role: InvitationRole;
  note: string | null;
  expires_at: string;
}

export interface RosterOut {
  id: string;
  semester: string;
  department: string;
  member_name: string;
  position: string | null;
  user_id: string | null;
  created_at: string;
}

export interface DocumentUploadOut {
  folder: string;
  filename: string;
  status: "processing";
}

// Owner system tab: GET /admin/system/backups.
// owner 시스템 탭: GET /admin/system/backups.
export interface BackupRunOut {
  kind: "backup" | "restore_check";
  ok: boolean;
  backup_name: string;
  note: string | null;
  finished_at: string;
}

export interface BackupStatusOut {
  last_backup: BackupRunOut | null;
  last_failure: BackupRunOut | null;
  last_check: BackupRunOut | null;
  backup_stale: boolean;
  check_stale: boolean;
  backup_stale_hours: number;
  check_stale_days: number;
}

// Admin quota controls (2026-12-08): GET /admin/quota and every change return
// the whole overview. `limit`/`remaining` null = no limit; `source` says why.
// 관리자 한도 조절 (2026-12-08): GET /admin/quota와 모든 변경이 전체 현황을
// 돌려준다. `limit`/`remaining`이 null이면 한도 없음. 이유는 `source`.
export type QuotaSource = "global_off" | "unlimited" | "custom" | "role";

export interface QuotaUserOut {
  user_id: string;
  name: string;
  nickname: string | null;
  role: Role;
  status: string;
  used_today: number;
  limit: number | null;
  remaining: number | null;
  source: QuotaSource;
  unlimited: boolean;
  daily_limit_override: number | null;
}

export interface QuotaOverviewOut {
  limits_enabled: boolean;
  reset_all_at: string | null;
  users: QuotaUserOut[];
  // Role defaults from server config, read-only (2026-12-13); null = no cap.
  // Optional until the API with it is live.
  // 서버 설정의 역할별 기본값, 읽기 전용 (2026-12-13). null이면 한도 없음.
  // 이 필드가 있는 API가 배포되기 전까지는 없을 수 있다.
  role_limits?: Partial<Record<Role, number | null>>;
}

// daily_limit null = back to the role default.
// daily_limit이 null이면 역할 기본으로.
export interface QuotaUserPatch {
  unlimited: boolean;
  daily_limit: number | null;
}

// 관리 → 공유 파일 and 내려받기 기록 (ADR-042, 운하 2026-12-25); mirrors api/app/schemas/downloads.py.
// 관리 → 공유 파일과 내려받기 기록 (ADR-042, 운하 2026-12-25). api/app/schemas/downloads.py와 같다.
export interface AdminSharedFile {
  id: string;
  name: string;
  // data-relative path, e.g. "추가/로고.png"
  // data 기준 경로, 예: "추가/로고.png"
  path: string;
  note: string | null;
  ext: string;
  // null when the file went missing from the server.
  // 서버에서 파일이 사라졌으면 null.
  size: number | null;
  available: boolean;
  added_by: string;
  created_at: string;
}

export interface AdminSharedFileList {
  files: AdminSharedFile[];
}

export interface BrowseFile {
  name: string;
  path: string;
  ext: string;
  size: number;
  // The file list's category and 비고 tags.
  // 파일 목록의 분류와 비고 태그.
  category: string;
  tags: string[];
  shared_id: string | null;
  // False for a personal-data file when the viewer is not 회장 (운하 2027-01-01).
  // 개인정보가 든 파일인데 보는 사람이 회장이 아니면 false (운하 2027-01-01).
  can_share?: boolean;
}

export interface BrowseResult {
  path: string;
  folders: string[];
  files: BrowseFile[];
}

export type DownloadKind = "document" | "shared";

export interface DownloadLogEntry {
  id: string;
  created_at: string;
  kind: DownloadKind;
  file_name: string;
  user_name: string;
  user_email: string;
  user_role: Role;
}

export interface DownloadLog {
  entries: DownloadLogEntry[];
}
