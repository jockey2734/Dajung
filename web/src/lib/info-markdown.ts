// Helper buttons for the 추가 정보 box (운하 2026-12-13): "+ 소제목" and "+ 목록"
// put a Markdown mark at the start of each line the cursor or selection touches.
// 추가 정보 칸의 도움 버튼 (운하 2026-12-13): "+ 소제목"과 "+ 목록"은 커서나
// 고른 부분이 닿은 줄마다 맨 앞에 마크다운 표시를 붙인다.

export const HEADING_MARK = "### ";
export const LIST_MARK = "- ";

// A line already marked as a heading or list item swaps marks instead of stacking them.
// 이미 소제목이나 목록인 줄은 표시를 겹쳐 붙이지 않고 바꾼다.
const ANY_MARK = /^(#{1,6} |[-*] )/;

export type Edit = { text: string; start: number; end: number };

export function markLines(text: string, start: number, end: number, mark: string): Edit {
  // A selection ending at the start of a line does not touch that line.
  // 줄 맨 앞에서 끝난 선택은 그 줄에 닿지 않은 것으로 본다.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const from = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  const stop = text.indexOf("\n", last);
  const to = stop === -1 ? text.length : stop;
  const lines = text.slice(from, to).split("\n");
  const marked = lines.map((line) => mark + line.replace(ANY_MARK, ""));
  const block = marked.join("\n");
  return { text: text.slice(0, from) + block + text.slice(to), start: from + block.length, end: from + block.length };
}
