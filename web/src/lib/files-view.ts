import type { FileEntry } from "@/types/files";

// Pure helpers for the 자료 page: file format, filters and sorting (2026-12-13).
// 자료 페이지용 순수 함수: 파일 형식, 거르기, 정렬 (2026-12-13).

export type FileFormat = "pdf" | "word" | "sheet" | "slides" | "note" | "text" | "other";

// By extension; .md files are our curated notes.
// 확장자 기준. .md는 우리 정리 노트다.
export function fileFormat(name: string): FileFormat {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "doc" || ext === "docx" || ext === "hwp" || ext === "hwpx") return "word";
  if (ext === "xls" || ext === "xlsx" || ext === "csv") return "sheet";
  if (ext === "ppt" || ext === "pptx") return "slides";
  if (ext === "md") return "note";
  if (ext === "txt") return "text";
  return "other";
}

// "2025-1" / "2025" → "2025"; anything without a year → null (학기 미상).
// "2025-1"·"2025" → "2025". 연도가 없으면 null (학기 미상).
export function yearOf(semester: string | null): string | null {
  const match = semester?.match(/^(\d{4})/);
  return match ? match[1] : null;
}

// The 시기 column (운하 2026-12-15): the archive knows a full semester for some files and
// only the year for others, so "2025-1" → "2025년 1학기", "2025" → "2025년", none → null.
// 시기 칸 (운하 2026-12-15): 어떤 파일은 학기까지, 어떤 파일은 연도만 안다.
// "2025-1" → "2025년 1학기", "2025" → "2025년", 없으면 null.
export function periodLabel(semester: string | null): string | null {
  const match = semester?.match(/^(\d{4})(?:-([12]))?$/);
  if (!match) return null;
  return match[2] ? `${match[1]}년 ${match[2]}학기` : `${match[1]}년`;
}

// Splits a file name into title and extension so the extension can be muted. Text
// copies of Hangul files keep both parts ("공지.hwp.txt" → [".hwp.txt"]); a name with
// no short extension keeps it all as the title.
// 파일명을 제목과 확장자로 나눠 확장자를 옅게 보이게 한다. 한글 파일의 텍스트 사본은
// 두 겹을 함께("공지.hwp.txt" → ".hwp.txt"), 짧은 확장자가 없으면 전부 제목.
export function splitExt(name: string): [string, string] {
  const match = name.match(/(\.(?:hwpx?|docx?|xlsx?|pptx?|pdf)\.txt|\.[A-Za-z0-9]{1,5})$/);
  if (!match || match.index === 0) return [name, ""];
  return [name.slice(0, match.index), match[1]];
}

export const UNKNOWN_YEAR = "unknown";
export type FileSort = "name" | "semester" | "chunks";

export interface FileFilters {
  type: string; // "all" or a doc_type
  year: string; // "all", a year, or UNKNOWN_YEAR
  query: string;
  // 🔒 제한 pill (운하 2026-12-13): only files with restricted parts.
  // 🔒 제한 알약 (운하 2026-12-13): 제한된 부분이 있는 파일만.
  restrictedOnly?: boolean;
}

export function filterFiles(
  files: FileEntry[],
  { type, year, query, restrictedOnly = false }: FileFilters,
): FileEntry[] {
  const squash = (text: string) => text.toLowerCase().replace(/\s+/g, "");
  const q = squash(query);
  return files.filter((file) => {
    if (type !== "all" && file.doc_type !== type) return false;
    if (restrictedOnly && !file.restricted) return false;
    const fileYear = yearOf(file.semester);
    if (year === UNKNOWN_YEAR ? fileYear !== null : year !== "all" && fileYear !== year) return false;
    return squash(file.source_file).includes(q);
  });
}

// Newest semester first ("2025-2" > "2025-1" > "2025"), unknown last; ties by name.
// 최신 학기 먼저 ("2025-2" > "2025-1" > "2025"), 미상은 마지막. 같으면 파일명순.
export function sortFiles(files: FileEntry[], sort: FileSort): FileEntry[] {
  const byName = (a: FileEntry, b: FileEntry) => a.source_file.localeCompare(b.source_file, "ko");
  const sorted = [...files];
  if (sort === "name") return sorted.sort(byName);
  if (sort === "chunks") return sorted.sort((a, b) => b.chunk_count - a.chunk_count || byName(a, b));
  return sorted.sort((a, b) => {
    if (a.semester === b.semester) return byName(a, b);
    if (a.semester === null) return 1;
    if (b.semester === null) return -1;
    return b.semester.localeCompare(a.semester);
  });
}

// Doc types present, most files first, for the type pills.
// 있는 종류를 파일 많은 순으로 — 종류 알약용.
export function typeCounts(files: FileEntry[]): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const file of files) counts.set(file.doc_type, (counts.get(file.doc_type) ?? 0) + 1);
  return [...counts]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

// Years present, newest first; UNKNOWN_YEAR last when some file has none.
// 있는 연도를 최신순으로. 연도 없는 파일이 있으면 UNKNOWN_YEAR를 마지막에.
export function yearOptions(files: FileEntry[]): string[] {
  const years = new Set<string>();
  let unknown = false;
  for (const file of files) {
    const year = yearOf(file.semester);
    if (year) years.add(year);
    else unknown = true;
  }
  const sorted = [...years].sort((a, b) => b.localeCompare(a));
  return unknown ? [...sorted, UNKNOWN_YEAR] : sorted;
}
