// Line diff for the 정보 and 정리 노트 histories: what changed between a version and the
// one before it (운하 brief, 2026-12-18). A plain longest-common-subsequence over lines;
// the texts are short club notes, so no library is needed.
// 정보·정리 노트 기록의 줄 비교: 한 판과 바로 앞 판 사이에 무엇이 바뀌었나 (운하 브리프,
// 2026-12-18). 줄 단위 최장 공통 부분열. 글이 짧은 동아리 노트라 라이브러리는 필요 없다.

export type DiffLineType = "same" | "add" | "del";

export interface DiffLine {
  type: DiffLineType;
  text: string;
}

export type DiffChunk = { kind: "lines"; lines: DiffLine[] } | { kind: "fold"; lines: DiffLine[] };

// Beyond this many cells the table would be slow; fall back to "all removed, all added".
// 이 칸 수를 넘으면 표가 느려진다. "모두 지움, 모두 더함"으로 대신한다.
const MAX_CELLS = 2_000_000;

function splitLines(text: string): string[] {
  return text === "" ? [] : text.replace(/\r\n/g, "\n").split("\n");
}

export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);

  // Common head and tail first: most saves touch a few lines in the middle.
  // 먼저 같은 앞뒤를 떼어 낸다. 저장은 대개 가운데 몇 줄만 바꾼다.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail += 1;
  }

  const same = (lines: string[]): DiffLine[] => lines.map((text) => ({ type: "same", text }));
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  return [...same(a.slice(0, head)), ...diffMiddle(midA, midB), ...same(a.slice(a.length - tail))];
}

function diffMiddle(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const m = b.length;
  if (n === 0) return b.map((text) => ({ type: "add", text }));
  if (m === 0) return a.map((text) => ({ type: "del", text }));
  if ((n + 1) * (m + 1) > MAX_CELLS) {
    return [...a.map((text): DiffLine => ({ type: "del", text })), ...b.map((text): DiffLine => ({ type: "add", text }))];
  }

  // lcs[i][j] = longest common run of a[i..] and b[j..], kept in one flat array.
  // lcs[i][j] = a[i..]와 b[j..]의 최장 공통 길이. 평평한 배열 하나에 담는다.
  const width = m + 1;
  const lcs = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      out.push({ type: "del", text: a[i] });
      i += 1;
    } else {
      out.push({ type: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < n) out.push({ type: "del", text: a[i++] });
  while (j < m) out.push({ type: "add", text: b[j++] });
  return out;
}

export function hasChanges(lines: DiffLine[]): boolean {
  return lines.some((line) => line.type !== "same");
}

// Keep `context` unchanged lines around each change; fold longer unchanged runs.
// A fold of a single line is not worth a button, so it stays shown.
// 바뀐 줄 둘레에 변하지 않은 줄을 `context`개 남기고, 더 긴 변하지 않은 구간은 접는다.
// 한 줄짜리 접기는 버튼 값어치가 없어 그대로 보인다.
export function foldUnchanged(lines: DiffLine[], context = 1): DiffChunk[] {
  const keep = lines.map((line) => line.type !== "same");
  lines.forEach((line, index) => {
    if (line.type === "same") return;
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k += 1) {
      keep[k] = true;
    }
  });

  const chunks: DiffChunk[] = [];
  let index = 0;
  while (index < lines.length) {
    const kept = keep[index];
    let end = index;
    while (end < lines.length && keep[end] === kept) end += 1;
    const run = lines.slice(index, end);
    if (!kept && run.length > 1) chunks.push({ kind: "fold", lines: run });
    else {
      const last = chunks.at(-1);
      if (last?.kind === "lines") last.lines.push(...run);
      else chunks.push({ kind: "lines", lines: run });
    }
    index = end;
  }
  return chunks;
}

export interface SectionText {
  title: string;
  body: string;
}

export interface SectionDiff {
  title: string;
  status: "added" | "removed" | "changed" | "renamed";
  lines: DiffLine[];
  // For "renamed": the old title.
  // "renamed"일 때 옛 제목.
  from?: string;
}

// 정보 compares section by section, matched by title; unchanged sections drop out.
// An empty body counts as no section.
// 정보는 제목으로 짝지어 섹션별로 비교한다. 바뀌지 않은 섹션은 빠진다. 빈 본문은 섹션이 없는 것과 같다.
export function diffSections(before: SectionText[], after: SectionText[]): SectionDiff[] {
  const body = (sections: SectionText[]) =>
    new Map(sections.filter((s) => s.body.trim() !== "").map((s) => [s.title, s.body]));
  const old = body(before);
  const now = body(after);
  const titles = [...now.keys(), ...[...old.keys()].filter((title) => !now.has(title))];

  const out: SectionDiff[] = [];
  for (const title of titles) {
    const was = old.get(title);
    const is = now.get(title);
    if (was === is) continue;
    const lines = diffLines(was ?? "", is ?? "");
    const status = was === undefined ? "added" : is === undefined ? "removed" : "changed";
    out.push({ title, status, lines });
  }

  // A section whose text moved under a new title (as is, or with small edits) is a
  // rename plus those edits, not a full add and a full remove: pair each new section
  // with a removed one that shares at least half its lines.
  // 글이 (그대로 또는 조금 고쳐) 새 제목 아래로 옮겨진 섹션은 통째 추가·삭제가 아니라 이름
  // 바뀜과 그 고친 줄이다: 새 섹션마다 줄의 절반 이상이 같은 지운 섹션과 짝짓는다.
  for (const added of out.filter((d) => d.status === "added")) {
    const body = now.get(added.title) ?? "";
    const removed = out.find(
      (d) => d.status === "removed" && sharedShare(old.get(d.title) ?? "", body) >= 0.5,
    );
    if (!removed) continue;
    out.splice(out.indexOf(removed), 1);
    const lines = diffLines(old.get(removed.title) ?? "", body);
    Object.assign(added, { status: "renamed", from: removed.title, lines: hasChanges(lines) ? lines : [] });
  }
  return out;
}

// Share of lines two texts have in common, against the longer one.
// 두 글이 함께 가진 줄의 비율 (긴 쪽 기준).
function sharedShare(before: string, after: string): number {
  const lines = diffLines(before, after);
  const longer = Math.max(lines.filter((l) => l.type !== "add").length, lines.filter((l) => l.type !== "del").length);
  return longer === 0 ? 0 : lines.filter((l) => l.type === "same").length / longer;
}
