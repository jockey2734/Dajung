"use client";

import { CitationBadge } from "@/components/chat/citation-badge";

// A tiny answer bubble with a real [1] badge, so the guide shows what citations
// do instead of describing them (2026-12-13). The source is an example.
// 실제 [1] 배지가 든 작은 답 말풍선 (2026-12-13). 설명 대신 직접 눌러 보게 한다.
// 출처는 예시다.
export function CitationDemo() {
  return (
    <figure className="flex flex-col gap-2 rounded-lg border border-hairline bg-canvas p-3">
      <p className="text-body-sm text-ink">
        녹차는 70~80℃ 물에 우리면 떫은맛이 덜합니다.
        <CitationBadge
          citation={{
            marker: 1,
            source_file: "예시: 차 우리기 기초.md",
            category: "예시 자료",
            locator: "물 온도",
            semester: null,
            snippet: "녹차는 끓는 물을 조금 식혀 70~80℃에서 우린다. 너무 뜨거우면 떫은맛이 강해진다.",
          }}
        />
      </p>
      <figcaption className="text-caption text-taupe">
        ↑ [1]에 마우스를 올리거나 눌러 보세요.
      </figcaption>
    </figure>
  );
}
