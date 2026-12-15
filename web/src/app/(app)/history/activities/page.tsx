import { ActivitiesClient } from "@/components/activities/activities-client";

// 활동 기록 (2026-12-15, ADR-039): every role reads, 집행부 write; reached from 연혁.
// 활동 기록 (2026-12-15, ADR-039): 모든 역할이 읽고 집행부가 쓴다. 연혁에서 들어온다.
export default function ActivitiesPage() {
  return <ActivitiesClient />;
}
