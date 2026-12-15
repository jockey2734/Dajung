// 활동 기록 (ADR-039): the same fixed lists as api/app/activities/vocab.py.
// 활동 기록 (ADR-039): api/app/activities/vocab.py와 같은 고정 목록.

export const ACTIVITY_KINDS = [
  "카페탐방",
  "커피 세미나",
  "티 세미나",
  "티클래스",
  "티파티",
  "다회",
  "MT",
  "총회",
  "홍보부스",
  "홈커밍데이",
  "동방투어",
  "기타",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const TEA_FAMILIES = ["녹차", "백차", "황차", "우롱", "홍차", "보이차", "허브", "커피", "기타"] as const;
export type TeaFamily = (typeof TEA_FAMILIES)[number];

// Taste words in three groups, as the form shows them.
// 입력 시트에 보이는 대로 세 묶음으로 나눈 맛·향 단어.
export const TASTE_GROUPS = [
  { label: "향", words: ["꽃향", "과일향", "꿀향", "풀향", "볶은향", "나무향", "흙향"] },
  { label: "맛", words: ["단맛", "감칠맛", "산미", "쓴맛", "떫은맛"] },
  { label: "바디", words: ["가벼움", "부드러움", "묵직함"] },
] as const;
export type Taste = (typeof TASTE_GROUPS)[number]["words"][number];

export const MAX_TEAS = 12;
export const MAX_TASTES = 8;

export interface ActivityTea {
  pantry_item_id: string | null;
  name: string;
  family: TeaFamily;
  in_pantry: boolean;
}

export interface Activity {
  id: string;
  start_date: string;
  end_date: string | null;
  semester: string;
  kind: ActivityKind;
  title: string;
  place: string | null;
  attendees: number | null;
  note: string | null;
  tastes: Taste[];
  teas: ActivityTea[];
  created_at: string;
  updated_at: string;
}

export interface ActivityTeaIn {
  pantry_item_id: string | null;
  name: string;
  family: TeaFamily;
}

export interface ActivityIn {
  start_date: string;
  end_date: string | null;
  kind: ActivityKind;
  title: string;
  place: string | null;
  attendees: number | null;
  note: string | null;
  tastes: Taste[];
  teas: ActivityTeaIn[];
}

export interface SemestersOut {
  semesters: string[];
  current: string;
}
