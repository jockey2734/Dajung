export interface FileEntry {
  doc_id: string;
  source_file: string;
  doc_type: string;
  semester: string | null;
  restricted: boolean;
  chunk_count: number;
  // A curated note under data/knowledge/ (ADR-036): 정리 badge + edit link.
  // data/knowledge/ 정리 노트 (ADR-036): 정리 배지 + 편집 링크.
  curated?: boolean;
  // Confirmed minutes: the row opens their own page (ADR-048).
  // 확정한 회의록: 줄을 누르면 제 페이지가 열린다 (ADR-048).
  minutes_id?: string | null;
}

export interface FileListResponse {
  files: FileEntry[];
}

// GET /files/{doc_id}: one file for the preview panel; locked = name and kind only.
// GET /files/{doc_id}: 미리 보기 창용 파일 하나. locked면 이름·종류만.
export interface FilePreviewChunk {
  index: number;
  locator: string | null;
  text: string;
  // What this piece is within the document, written when it was indexed (운하 2027-01-01).
  // Optional so an older API simply shows the piece number.
  // 이 조각이 문서에서 어떤 부분인지 색인할 때 쓴 문장 (운하 2027-01-01). 옛 API에서는 값이
  // 없어 조각 번호가 보이도록 선택 항목으로 둔다.
  context?: string | null;
}

export interface FilePreview {
  doc_id: string;
  source_file: string;
  doc_type: string;
  semester: string | null;
  restricted: boolean;
  curated: boolean;
  locked: boolean;
  description: string | null;
  chunks: FilePreviewChunk[];
  // The original can be downloaded (ADR-042, 운하 2026-12-25): not locked, not a curated
  // note, and on the server. Optional so an older API simply shows no button.
  // 원본을 내려받을 수 있다 (ADR-042, 운하 2026-12-25): 잠기지 않았고, 정리 노트가 아니고,
  // 서버에 있다. 옛 API에서는 값이 없어 버튼이 안 보이도록 선택 항목으로 둔다.
  downloadable?: boolean;
  file_size?: number | null;
}

// GET /shared-files: files outside the list that the owner or 회장 picked by hand
// (logo, Hangul forms). The server path never reaches the browser.
// GET /shared-files: 운영자나 회장이 하나씩 고른 목록 밖 파일 (로고, 한글 서식).
// 서버 경로는 브라우저로 오지 않는다.
export interface SharedFile {
  id: string;
  name: string;
  note: string | null;
  ext: string;
  size: number;
  has_thumbnail: boolean;
  created_at: string;
}

export interface SharedFileListResponse {
  files: SharedFile[];
}

// GET /budget-files: receipts and ledgers for 기획부 and 총무부 (운하 2027-01-01).
// GET /budget-files: 기획부와 총무부가 보는 영수증·장부 (운하 2027-01-01).
export interface BudgetFile {
  id: string;
  name: string;
  category: string;
  semester: string | null;
  size: number;
}

export interface BudgetFileListResponse {
  files: BudgetFile[];
}
