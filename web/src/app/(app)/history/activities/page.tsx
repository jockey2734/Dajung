import { redirect } from "next/navigation";

// 활동 기록 moved to its own tab (운하 2026-12-15); keep the first address working.
// 활동 기록은 자기 탭으로 옮겼다 (운하 2026-12-15). 처음 주소도 계속 열리게 둔다.
export default function OldActivitiesPage() {
  redirect("/activities");
}
