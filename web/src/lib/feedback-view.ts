import type { Citation } from "@/lib/chat-types";
import { readableLocator } from "@/lib/citation-text";
import type { FeedbackCitationOut, FeedbackItemOut } from "@/types/admin-feedback";
import type { FileEntry } from "@/types/files";

// 피드백 tab readouts (운하 2026-12-13).
// 피드백 탭 표시 (운하 2026-12-13).

// The 정보 page owns this curated file (ADR-035).
// 이 정리 파일은 정보 페이지 몫이다 (ADR-035).
export const CURRENT_INFO_FILE = "현재_정보.md";

// The API's citations in the chat's shape, so the same [n] badges render.
// API 인용을 채팅 모양으로 바꿔 같은 [n] 배지가 그려지게 한다.
export function toCitations(raw: FeedbackCitationOut[] | undefined): Citation[] {
  return (raw ?? []).flatMap((c): Citation[] => {
    if (c.kind === "web") {
      return c.url ? [{ kind: "web", title: c.title ?? c.url, url: c.url }] : [];
    }
    if (c.marker == null || !c.source_file) return [];
    return [
      {
        kind: "doc",
        marker: c.marker,
        source_file: c.source_file,
        locator: c.locator ?? "",
        category: c.category ?? "",
        semester: c.semester,
        snippet: c.snippet ?? "",
      },
    ];
  });
}

export interface SourceRow {
  label: string; // "[1]" or "웹"
  name: string;
  detail: string | null;
  fix: { href: string; text: string; external?: boolean };
}

// Where to fix a cited file: 현재 정보 → /info, a curated note → its editor, anything
// else → 자료, searched for that file.
// 인용된 파일을 고치는 곳: 현재 정보 → /info, 정리 노트 → 그 편집기, 그 밖 → 그 파일로
// 검색한 자료.
export function fixLink(sourceFile: string, files: Map<string, FileEntry>): SourceRow["fix"] {
  if (sourceFile === CURRENT_INFO_FILE) return { href: "/info", text: "현재 정보 수정하기" };
  const entry = files.get(sourceFile);
  if (entry?.curated) {
    return { href: `/files/notes/${encodeURIComponent(entry.doc_id)}`, text: "노트 수정하기" };
  }
  return { href: `/files?q=${encodeURIComponent(sourceFile)}`, text: "자료에서 보기" };
}

// One row per cited source, by marker; repeats of a file under several markers stay,
// since each [n] in the answer points at its own row.
// 인용된 출처마다 한 줄, marker 순. 같은 파일이 여러 marker로 나와도 둔다 — 답의 [n]이
// 저마다 자기 줄을 가리킨다.
export function sourceRows(citations: Citation[], files: Map<string, FileEntry>): SourceRow[] {
  const docs = citations
    .flatMap((c) => (c.kind === "web" ? [] : [c]))
    .sort((a, b) => a.marker - b.marker)
    .map((c) => ({
      label: `[${c.marker}]`,
      name: c.source_file === CURRENT_INFO_FILE ? "현재 정보" : c.source_file,
      detail: readableLocator(c.locator) || null,
      fix: fixLink(c.source_file, files),
    }));
  const web = citations.flatMap((c) =>
    c.kind === "web"
      ? [{ label: "웹", name: c.title, detail: null, fix: { href: c.url, text: "열기", external: true } }]
      : [],
  );
  return [...docs, ...web];
}

export function filesByName(files: FileEntry[]): Map<string, FileEntry> {
  const map = new Map<string, FileEntry>();
  for (const file of files) if (!map.has(file.source_file)) map.set(file.source_file, file);
  return map;
}

export function isResolved(item: FeedbackItemOut): boolean {
  return Boolean(item.resolved_at);
}

// The 2-line preview of a collapsed card: markdown marks and [n] dropped, one line.
// 접힌 카드의 두 줄 미리 보기: 마크다운 기호와 [n]을 빼고 한 줄로.
export function plainPreview(markdown: string): string {
  return markdown
    .replace(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/gm, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "· ")
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, "$1$2")
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\*)/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/[ \t]*\[\d+\]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^·\s*/, "")
    .trim();
}
