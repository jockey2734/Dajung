// Mirrors api/app/schemas/hall_of_fame.py (명예의 전당, 2026-12-12).
// api/app/schemas/hall_of_fame.py를 그대로 반영 (명예의 전당, 2026-12-12).

export type HallCategory = "operations" | "events" | "tea" | "culture";
// Shown in place of the category (운하 2026-12-13); set per person in the server file.
// 분류 자리에 보인다 (운하 2026-12-13). 서버 파일에서 사람마다 정한다.
export type HallBadge = "creator" | "founder";

export interface Inductee {
  name: string;
  monogram: string;
  // 기수, counted by the year joined (2015 = 1기).
  // 기수 — 들어온 해로 센다 (2015 = 1기).
  cohort: number;
  category: HallCategory;
  title: string;
  summary: string;
  story: string;
  featured: boolean;
  badge?: HallBadge | null;
  achievements: { label: string; value: string }[];
  tributes: { quote: string; by: string | null }[];
  links: { label: string; href: string }[];
}

export interface HallOfFame {
  inductees: Inductee[];
}
