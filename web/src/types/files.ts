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
