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
}
