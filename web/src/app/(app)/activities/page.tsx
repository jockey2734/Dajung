import { ActivitiesClient } from "@/components/activities/activities-client";

// 활동 기록 (2026-12-15, ADR-039): every role reads, 집행부 write; its own tab.
// 활동 기록 (2026-12-15, ADR-039): 모든 역할이 읽고 집행부가 쓴다. 자기 탭이 있다.
export default function ActivitiesPage() {
  // The page's own sage-cream backdrop under the white paper sheet (운하 brief,
  // 2026-12-16); the document scrolls, so no overflow box here.
  // 흰 종이 아래 페이지 자기 세이지·크림 바탕 (운하 브리프, 2026-12-16). 문서가
  // 스크롤되므로 overflow 상자는 두지 않는다.
  return (
    <main className="flex flex-1 flex-col bg-page">
      <ActivitiesClient />
    </main>
  );
}
