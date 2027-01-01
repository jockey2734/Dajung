import type {
  Attendee,
  MinutesBody,
  MinutesKind,
  MinutesLine,
  MinutesListItem,
  MinutesState,
  MinutesTodo,
  RosterMember,
} from "@/types/minutes";

// Rules of the 회의록 page (ADR-048) without React, so tests check them directly.
// 회의록 페이지의 규칙 (ADR-048). React 없이 두어 테스트가 바로 확인한다.

export const KINDS: readonly MinutesKind[] = ["regular", "urgent", "other"];
// Mirrors api/app/minutes/store.py KIND_LABELS: the api builds the same automatic title.
// api/app/minutes/store.py KIND_LABELS와 같다. api가 같은 자동 제목을 만든다.
export const KIND_LABELS: Record<MinutesKind, string> = {
  regular: "정기 회의",
  urgent: "긴급 회의",
  other: "기타",
};

// Mirrors api/app/roster_doc.py DEPARTMENT_ORDER.
// api/app/roster_doc.py DEPARTMENT_ORDER와 같다.
export const DEPARTMENTS = ["회장단", "기획부", "운영지원부", "홍보부", "총무부"] as const;

// Mirrors the limits in api/app/schemas/minutes.py.
// api/app/schemas/minutes.py의 한도와 같다.
export const MAX = {
  title: 100,
  agenda: 30,
  agendaChars: 200,
  attendees: 100,
  nameChars: 100,
  line: 1000,
  content: 300,
  todos: 100,
  etc: 100,
  memo: 200_000,
} as const;

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// "2027-01-09" → "01.09"
export function shortDate(iso: string): string {
  return iso.slice(5).replace("-", ".");
}

// "2027-01-09" → "01.09 (토)"
export function dayLabel(iso: string): string {
  return `${shortDate(iso)} (${WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]})`;
}

export function todayInSeoul(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// 1학기 = March to August, 2학기 = September to the end of February.
// 1학기는 3~8월, 2학기는 9월부터 다음 해 2월 말까지.
export function semesterRange(semester: string): { min: string; max: string } {
  const [year, term] = semester.split("-");
  if (term === "1") return { min: `${year}-03-01`, max: `${year}-08-31` };
  const end = Number(year) + 1;
  const lastDay = new Date(Date.UTC(end, 2, 0)).getUTCDate();
  return { min: `${year}-09-01`, max: `${end}-02-${lastDay}` };
}

export function autoTitle(date: string, kind: MinutesKind): string {
  return `${date} ${KIND_LABELS[kind]}`;
}

// The list already shows the date, so an automatic title drops it there.
// 목록에는 날짜가 따로 있어, 자동 제목은 거기서 날짜를 뺀다.
export function listTitle(item: Pick<MinutesListItem, "title" | "meeting_date">): string {
  return item.title.startsWith(`${item.meeting_date} `)
    ? item.title.slice(item.meeting_date.length + 1)
    : item.title;
}

// Newest semester first; the api already sorts the meetings inside.
// 최신 학기부터. 그 안의 순서는 api가 이미 정했다.
export function groupBySemester(items: MinutesListItem[]): [string, MinutesListItem[]][] {
  const groups = new Map<string, MinutesListItem[]>();
  for (const item of items) groups.set(item.semester, [...(groups.get(item.semester) ?? []), item]);
  return [...groups].sort(([a], [b]) => b.localeCompare(a));
}

// --- attendance ---
// --- 출석 ---

function samePerson(a: { name: string; department: string | null }, b: RosterMember): boolean {
  return a.name === b.name && a.department === b.department;
}

export function isPresent(attendees: Attendee[], member: RosterMember): boolean {
  return attendees.some((person) => samePerson(person, member));
}

export function outsiders(attendees: Attendee[], roster: RosterMember[]): Attendee[] {
  return attendees.filter((person) => !roster.some((member) => samePerson(person, member)));
}

// Roster people in roster order, then the others in the order they were added.
// 명단 사람은 명단 순서로, 그 뒤에 따로 적은 사람을 적은 순서로.
export function withPresence(
  attendees: Attendee[],
  roster: RosterMember[],
  present: (member: RosterMember) => boolean,
): Attendee[] {
  return [...roster.filter(present).map((member) => ({ ...member })), ...outsiders(attendees, roster)];
}

export function groupByDepartment(members: RosterMember[]): [string, RosterMember[]][] {
  const groups = new Map<string, RosterMember[]>();
  for (const member of members) {
    groups.set(member.department, [...(groups.get(member.department) ?? []), member]);
  }
  return [...groups];
}

// --- evidence ---
// --- 근거 ---

// FNV-1a, 32 bit, over UTF-8: the same as api/app/minutes/draft.py line_mark.
// UTF-8 위의 FNV-1a 32비트. api/app/minutes/draft.py line_mark와 같다.
export function lineMark(text: string): string {
  let value = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text.trim())) {
    value = Math.imul(value ^ byte, 0x01000193) >>> 0;
  }
  return value.toString(16).padStart(8, "0");
}

export type MemoLine = { start: number; end: number; text: string };

// Every memo line by its mark, with where it sits in the memo.
// 메모의 줄을 표시값으로 찾는다. 메모 안의 자리도 함께.
export function memoLines(memo: string): Map<string, MemoLine> {
  const found = new Map<string, MemoLine>();
  for (const match of memo.matchAll(/[^\r\n]+/g)) {
    const text = match[0].trim();
    if (text === "") continue;
    const start = match.index + match[0].indexOf(text);
    const mark = lineMark(text);
    if (!found.has(mark)) found.set(mark, { start, end: start + text.length, text });
  }
  return found;
}

// The memo lines a row points at; empty when they were edited away. null = not from a memo.
// 줄이 가리키는 메모 줄. 고쳐서 없어졌으면 빈 배열. null이면 메모에서 온 줄이 아니다.
export function evidenceLines(evidence: string | null, lines: Map<string, MemoLine>): MemoLine[] | null {
  if (!evidence?.startsWith("memo:")) return null;
  return evidence
    .slice("memo:".length)
    .split(",")
    .flatMap((mark) => lines.get(mark) ?? []);
}

// --- what the editor holds and what it sends ---
// --- 편집기가 드는 것과 보내는 것 ---

// A row in the editor: a line plus a key that stays while it is edited and moved.
// 편집기의 한 줄: 고치고 옮기는 동안 그대로인 key를 단 줄.
export type Keyed<T> = T & { key: string };
export type DraftBody = {
  content: Keyed<MinutesLine>[];
  todos: Keyed<MinutesTodo>[];
  etc: Keyed<MinutesLine>[];
};
export type Draft = Omit<MinutesState, "body"> & { body: DraftBody };

let nextKey = 0;
function keyed<T>(row: T): Keyed<T> {
  nextKey += 1;
  return { ...row, key: `row-${nextKey}` };
}

export function newLine(text = ""): Keyed<MinutesLine> {
  return keyed({ text, evidence: null, by_ai: false });
}

export function newTodo(text = ""): Keyed<MinutesTodo> {
  return keyed({ text, evidence: null, by_ai: false, department: null, due: null, done: false });
}

export function toDraft(state: MinutesState): Draft {
  return {
    meeting_date: state.meeting_date,
    kind: state.kind,
    title: state.title,
    agenda: [...state.agenda],
    attendees: state.attendees.map((person) => ({ ...person })),
    body: {
      content: state.body.content.map(keyed),
      todos: state.body.todos.map(keyed),
      etc: state.body.etc.map(keyed),
    },
  };
}

const line = (row: MinutesLine): MinutesLine => ({
  text: row.text.trim(),
  evidence: row.evidence,
  by_ai: row.by_ai,
});

// Empty rows stay on the screen but are not saved; the api refuses them.
// 빈 줄은 화면에만 있고 저장하지 않는다. api가 거절한다.
export function toBody(body: DraftBody): MinutesBody {
  const filled = (row: MinutesLine) => row.text.trim() !== "";
  return {
    content: body.content.filter(filled).map(line),
    todos: body.todos.filter(filled).map((row) => ({
      ...line(row),
      department: row.department,
      due: row.due?.trim() || null,
      done: row.done,
    })),
    etc: body.etc.filter(filled).map(line),
  };
}

// A blank title or a date the api would refuse is left out, so the rest still saves.
// 빈 제목이나 api가 거절할 날짜는 빼고 보낸다. 나머지는 그대로 저장된다.
export function dateProblem(date: string, semester: string): string | null {
  const { min, max } = semesterRange(semester);
  if (!isIsoDate(date)) return "날짜를 끝까지 골라 주세요.";
  if (date < min || date > max) {
    return `이 회의록은 ${semester}학기 것이라 그 학기 안의 날짜만 고를 수 있어요.`;
  }
  return null;
}

export type Changes = Partial<MinutesState>;

export function toState(draft: Draft): MinutesState {
  return { ...draft, title: draft.title.trim(), body: toBody(draft.body) };
}

export function changesSince(saved: MinutesState, draft: Draft, semester: string): Changes {
  const now = toState(draft);
  const changes: Changes = {};
  const differs = (key: keyof MinutesState) => JSON.stringify(now[key]) !== JSON.stringify(saved[key]);
  if (differs("meeting_date") && dateProblem(now.meeting_date, semester) === null) {
    changes.meeting_date = now.meeting_date;
  }
  if (differs("title") && now.title !== "") changes.title = now.title;
  if (differs("kind")) changes.kind = now.kind;
  if (differs("agenda")) changes.agenda = now.agenda;
  if (differs("attendees")) changes.attendees = now.attendees;
  if (differs("body")) changes.body = now.body;
  return changes;
}

// The server's answer in the same key order as toState, so the two compare as text.
// 서버 답을 toState와 같은 순서로 맞춘다. 둘을 글자로 비교할 수 있다.
export function savedState(state: MinutesState): MinutesState {
  return toState(toDraft({
    ...state,
    attendees: state.attendees.map(({ name, department, position }) => ({ name, department, position })),
  }));
}

// One version as plain lines, for 바뀐 점 in the history.
// 한 판을 글줄로. 수정 기록의 바뀐 점에 쓴다.
export function asText(state: MinutesState): string {
  const bullets = (rows: string[]) => (rows.length > 0 ? rows.map((row) => `- ${row}`) : ["(없음)"]);
  const todos = state.body.todos.map((todo) =>
    [`[${todo.done ? "x" : " "}] ${todo.text}`, todo.department, todo.due].filter(Boolean).join(" · "),
  );
  return [
    `제목: ${state.title}`,
    `날짜: ${state.meeting_date}`,
    `종류: ${KIND_LABELS[state.kind]}`,
    "회의안건",
    ...bullets(state.agenda),
    "출석부",
    ...bullets(state.attendees.map((person) => person.name)),
    "회의내용",
    ...bullets(state.body.content.map((row) => row.text)),
    "할 일",
    ...bullets(todos),
    "그 외",
    ...bullets(state.body.etc.map((row) => row.text)),
  ].join("\n");
}
