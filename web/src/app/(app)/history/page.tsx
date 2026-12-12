import { TimelineClient } from "@/components/timeline/timeline-client";

// 연혁 (2026-12-12): every role, members included. The page itself scrolls with the
// window so the wide-screen track can pin to the screen.
// 연혁 (2026-12-12): 부원 포함 모든 역할. 넓은 화면 트랙이 화면에 고정되도록 페이지가
// 창과 함께 스크롤한다.
export default function HistoryPage() {
  return (
    <div className="flex flex-1 flex-col bg-page">
      <TimelineClient />
    </div>
  );
}
