// Citation hover text, tidied for display (운하 2026-12-13). New answers get
// plain-text snippets from the API (rag/snippet.py); answers saved before that
// hold the chunk's first 120 raw Markdown characters, so the same clean-up runs
// here too.
// 인용 미리보기 글을 보여주기 좋게 다듬는다 (운하 2026-12-13). 새 답변은 API가
// 일반 글 미리보기를 준다 (rag/snippet.py). 그 전에 저장된 답변은 청크 앞 120자
// 마크다운 원문이라 여기서도 같은 정리를 한다.

const OLD_SNIPPET_CHARS = 120;
const ELLIPSIS = "…";

const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const HORIZONTAL_RULE = /^\s*([-*_]\s*){3,}$/;
const TABLE_ROW = /^\s*\||\|\s*$|\s\|\s/;
const LINE_MARKS = /^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/;

function inline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[A-Za-z][^>]*>/g, "")
    .replace(/(?<![-\p{L}\p{N}_*])(\*\*|__)(?!\s)(.+?)(?<![\s-])\1/gu, "$2")
    .replace(/(?<!\S)\*\*|\*\*(?!\S)/g, "")
    .replace(/`/g, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!|])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function plainLines(markdown: string): string[] {
  const lines: string[] = [];
  for (const raw of markdown.split(/\r?\n/)) {
    if (TABLE_RULE.test(raw) || HORIZONTAL_RULE.test(raw)) continue;
    const line = raw.trim();
    const plain = TABLE_ROW.test(line)
      ? line
          .replace(/^\||\|$/g, "")
          .split("|")
          .map(inline)
          .filter(Boolean)
          .join(" ")
      : inline(line.replace(LINE_MARKS, ""));
    if (plain) lines.push(plain);
  }
  return lines;
}

function stem(fileName: string): string {
  const base = fileName.split("/").pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).trim();
}

// Plain text from a stored snippet: Markdown dropped, a leading repeat of the file
// name removed, and "…" when an old 120-character cut ended mid-text.
// 저장된 미리보기를 일반 글로: 마크다운을 빼고, 앞에 되풀이된 파일 이름을 지우고,
// 옛 120자 자르기가 글 중간에서 끝났으면 "…"를 붙인다.
export function tidySnippet(snippet: string, sourceFile: string): string {
  let text = plainLines(snippet).join(" ");
  const title = stem(sourceFile);
  if (title && text.startsWith(title + " ")) text = text.slice(title.length + 1);
  if (text && snippet.length === OLD_SNIPPET_CHARS && !text.endsWith(ELLIPSIS)) {
    text += ELLIPSIS;
  }
  return text;
}

// "sec" only says "a Word section" and tells the reader nothing, so it is hidden;
// page, slide and sheet locators stay.
// "sec"는 "워드 구역"이라는 뜻뿐이라 읽는 사람에게 쓸모가 없어 숨긴다. 쪽·슬라이드·
// 시트 위치는 둔다.
export function shownLocator(locator: string | null | undefined): string {
  const value = (locator ?? "").trim();
  return value === "sec" ? "" : value;
}

// The index writes a place as "p.3", "slide:2" or "sheet:예산". Every screen says it the way
// a reader would: "3쪽", "슬라이드 2", "예산 시트" (운하 2027-01-01 자료 preview, 2027-01-02
// chat sources and feedback).
// 색인은 위치를 "p.3", "slide:2", "sheet:예산"으로 쓴다. 모든 화면이 읽는 사람이 말하는 대로
// 보여 준다: "3쪽", "슬라이드 2", "예산 시트" (운하 2027-01-01 자료 미리 보기, 2027-01-02 채팅
// 출처와 피드백).
const PAGE_LOCATOR = /^p\.\s*(\d+)$/;
const SLIDE_LOCATOR = /^slide:\s*(\d+)$/;
const SHEET_LOCATOR = /^sheet(?::\s*(.+))?$/;

export function readableLocator(locator: string | null | undefined): string {
  const value = shownLocator(locator);
  const page = PAGE_LOCATOR.exec(value);
  if (page) return `${page[1]}쪽`;
  const slide = SLIDE_LOCATOR.exec(value);
  if (slide) return `슬라이드 ${slide[1]}`;
  const sheet = SHEET_LOCATOR.exec(value);
  if (sheet) return sheet[1] ? `${sheet[1]} 시트` : "시트";
  return value;
}

// "category · locator · semester" without empty parts.
// 빈 부분 없이 "분류 · 위치 · 학기".
export function citationMeta(
  category: string | null | undefined,
  locator: string | null | undefined,
  semester: string | null | undefined,
): string {
  return [category, readableLocator(locator), semester]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}
