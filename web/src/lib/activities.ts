import type { Activity, ActivityIn, TeaFamily } from "@/types/activities";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// "2026-12-13" read as a calendar day, never shifted by the browser's time zone.
// "2026-12-13"을 달력 날짜로 읽는다. 브라우저 시간대로 밀리지 않게.
function parts(iso: string): { year: number; month: number; day: number; weekday: string } {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return { year, month, day, weekday };
}

// "12.13 (토)", or a range: "9.11–13", "2.27–3.2" (운하 spec, 2026-12-15).
// "12.13 (토)" 또는 기간: "9.11–13", "2.27–3.2" (운하 설계, 2026-12-15).
export function dateLabel(start: string, end: string | null): string {
  const a = parts(start);
  if (!end || end === start) return `${a.month}.${a.day} (${a.weekday})`;
  const b = parts(end);
  if (a.year === b.year && a.month === b.month) return `${a.month}.${a.day}–${b.day}`;
  return `${a.month}.${a.day}–${b.month}.${b.day}`;
}

// The journal's date column (운하 brief, 2026-12-16): "12.16" big, the weekday under it,
// and "~12.18" when the activity ran over several days.
// 일지의 날짜 단 (운하 브리프, 2026-12-16): 크게 "12.16", 아래에 요일, 여러 날이면
// "~12.18".
export function entryDate(start: string, end: string | null): { day: string; weekday: string; until: string | null } {
  const a = parts(start);
  const until = end && end !== start ? `~${shortDate(end)}` : null;
  return { day: `${a.month}.${a.day}`, weekday: `${a.weekday}요일`, until };
}

// Whether a memo is long enough to fold under 더 보기 (about three lines of text).
// 메모가 더 보기로 접을 만큼 긴지 (글 세 줄쯤).
export function noteIsLong(note: string): boolean {
  return note.length > 140 || note.split("\n").length > 3;
}

// Short date under each cup: "12.13".
// 찻잔 아래 짧은 날짜: "12.13".
export function shortDate(iso: string): string {
  const { month, day } = parts(iso);
  return `${month}.${day}`;
}

// "2026-2" → "2026년 2학기".
export function semesterLabel(semester: string): string {
  const [year, term] = semester.split("-");
  return `${year}년 ${term}학기`;
}

// Each tea family's liquor colour (globals.css --color-liquor-*). Full class names so
// Tailwind keeps them.
// 차 계열마다 찻물 색 (globals.css --color-liquor-*). Tailwind가 남기도록 클래스 이름 전체로.
export const LIQUOR_CLASS: Record<TeaFamily, string> = {
  녹차: "text-liquor-green",
  백차: "text-liquor-white",
  황차: "text-liquor-yellow",
  우롱: "text-liquor-oolong",
  홍차: "text-liquor-black",
  보이차: "text-liquor-puer",
  허브: "text-liquor-herb",
  커피: "text-liquor-coffee",
  기타: "text-liquor-other",
};

// A cup takes the colour of the first tea served; null = an empty cup.
// 찻잔은 처음 나온 차의 색이다. null = 빈 찻잔.
export function cupFamily(activity: Activity): TeaFamily | null {
  return activity.teas[0]?.family ?? null;
}

// Oldest first, for the cup row (the list itself is newest first).
// 찻잔 줄은 오래된 것부터 (목록은 최신부터).
export function oldestFirst(activities: Activity[]): Activity[] {
  return [...activities].sort(
    (a, b) => a.start_date.localeCompare(b.start_date) || a.created_at.localeCompare(b.created_at),
  );
}

// Kinds present in this semester, in the fixed order, for the filter row.
// 이 학기에 있는 종류만 고정 순서대로 (필터 줄).
export function kindsPresent(activities: Activity[], order: readonly string[]): string[] {
  const seen = new Set(activities.map((a) => a.kind));
  return order.filter((kind) => seen.has(kind as Activity["kind"]));
}

// "동아리방 · 12명" with whichever parts exist.
// 있는 것만 이어 "동아리방 · 12명".
export function placeLine(activity: Pick<Activity, "place" | "attendees">): string {
  const bits = [activity.place, activity.attendees === null ? null : `${activity.attendees}명`];
  return bits.filter(Boolean).join(" · ");
}

// The form's own checks, phrased like the API's (the API checks again).
// 입력 시트의 자체 검사. 문구는 API와 맞춘다 (API가 다시 확인한다).
export function formProblem(body: ActivityIn): string | null {
  if (!body.start_date) return "날짜를 골라 주세요.";
  if (!body.title.trim()) return "제목을 적어 주세요.";
  if (body.end_date && body.end_date < body.start_date) return "끝나는 날이 시작하는 날보다 빠릅니다.";
  if (body.attendees !== null && (!Number.isInteger(body.attendees) || body.attendees < 0 || body.attendees > 300))
    return "인원은 0명부터 300명까지 적을 수 있습니다.";
  if (body.teas.some((tea) => !tea.name.trim())) return "이름이 빈 차가 있습니다. 적거나 빼 주세요.";
  return null;
}
