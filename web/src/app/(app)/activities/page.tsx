import { ActivitiesClient } from "@/components/activities/activities-client";

// 활동 기록 (2026-12-15, ADR-039): every role reads, 집행부 write; its own tab.
// 활동 기록 (2026-12-15, ADR-039): 모든 역할이 읽고 집행부가 쓴다. 자기 탭이 있다.
export default function ActivitiesPage() {
  return <ActivitiesClient />;
}
