// Mirrors api/app/schemas/hall_of_fame.py (명예의 전당, 2026-12-12).
// api/app/schemas/hall_of_fame.py를 그대로 반영 (명예의 전당, 2026-12-12).

export type HallCategory = "operations" | "events" | "tea" | "culture";

export interface Inductee {
  name: string;
  monogram: string;
  // Semester joined, "YYYY-1" / "YYYY-2".
  // 입부 학기 "YYYY-1"/"YYYY-2".
  joined: string;
  category: HallCategory;
  title: string;
  summary: string;
  story: string;
  featured: boolean;
  achievements: { label: string; value: string }[];
  tributes: { quote: string; by: string | null }[];
  links: { label: string; href: string }[];
}

export interface HallOfFame {
  inductees: Inductee[];
}
