// Paid fallback badge (ADR-033): Claude wrote this answer because the local
// model failed twice. Shows when the 30-minute paid window ends, in KST.
// 유료 대체 배지 (ADR-033): 로컬 모델이 두 번 실패해 Claude가 이 답을 썼다.
// 30분 유료 창이 끝나는 시각을 KST로 보여 준다.
const KST_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function PaidBadge({ paidUntil }: { paidUntil?: string }) {
  if (!paidUntil) return null;
  const parsed = Date.parse(paidUntil);
  if (Number.isNaN(parsed)) return null;
  return (
    <span className="inline-flex items-center rounded-full bg-tea-green-soft px-2 py-0.5 text-caption text-tea-green">
      {`유료 모델(Claude) · ${KST_TIME.format(new Date(parsed))}까지`}
    </span>
  );
}
