"use client";

import { Download } from "lucide-react";

import { originalDownloadUrl } from "@/lib/files-view";
import { useSourceOriginal } from "@/lib/source-originals";
import { cn } from "@/lib/utils";

// "원본 받기" inside an open source card (운하 2027-01-01). Mounted only while the card is
// open, so the lookup starts then. A plain link, like the one on 자료: the browser streams
// the file, and the login stays in this window (the iPhone home-screen app needs that).
// 열린 근거 카드 안의 "원본 받기" (운하 2027-01-01). 카드가 열려 있을 때만 마운트되어 그때
// 찾기 시작한다. 자료의 링크처럼 보통 링크다: 파일은 브라우저가 흘려받고, 로그인은 이 창에
// 남는다 (아이폰 홈 화면 앱에 필요하다).
export function SourceOriginalLink({ sourceFile, className }: { sourceFile: string; className?: string }) {
  const docId = useSourceOriginal(sourceFile);
  if (docId === null) return null;
  return (
    <a
      href={originalDownloadUrl(docId)}
      download
      aria-label={`${sourceFile} 원본 받기`}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-hairline-strong px-2.5 text-caption text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      <Download aria-hidden className="size-3.5 text-primary" />
      원본 받기
    </a>
  );
}
