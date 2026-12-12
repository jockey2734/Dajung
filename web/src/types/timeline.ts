// Mirrors api/app/schemas/timeline.py (club history timeline, 2026-12-12).
// api/app/schemas/timeline.py를 그대로 반영 (동아리 연혁 타임라인, 2026-12-12).

export interface PresidentTerm {
  name: string;
  // Semesters "YYYY-1" / "YYYY-2"; end is null while in office.
  // 학기 "YYYY-1"/"YYYY-2". 재임 중이면 end는 null.
  start: string;
  end: string | null;
}

export interface TimelineEvent {
  // "YYYY", "YYYY-MM" or "YYYY-MM-DD", as precise as known.
  // 아는 만큼의 날짜: "YYYY", "YYYY-MM", "YYYY-MM-DD".
  date: string;
  year: number;
  title: string;
  kind: "milestone" | "activity";
  description: string;
}

export interface Timeline {
  founded: number | null;
  presidents: PresidentTerm[];
  events: TimelineEvent[];
}
