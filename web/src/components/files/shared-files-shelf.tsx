"use client";

import { useState } from "react";
import Image from "next/image";
import { Download } from "lucide-react";

import { extLabel, formatBytes, sharedFileUrl } from "@/lib/files-view";
import { cn } from "@/lib/utils";
import type { SharedFile } from "@/types/files";
import { FormatIcon, SHEET } from "./file-bits";

// Files outside the list that the owner or 회장 picked by hand — the logo, Hangul forms —
// on top of 자료 for 집행부 and up (ADR-042, 운하 2026-12-25). Each card is the download
// link itself, in the list's sheet material; pictures show the server's small thumbnail.
// The parent renders it only when something is shared, so the page is unchanged until then.
// 운영자나 회장이 하나씩 고른 목록 밖 파일(로고, 한글 서식)을 자료 위쪽에 둔다 (ADR-042,
// 운하 2026-12-25). 카드 자체가 내려받기 링크이고 목록과 같은 시트 재질이며, 그림은
// 서버가 만든 작은 미리 보기를 보인다. 공유한 것이 있을 때만 부모가 그리므로 그 전까지
// 페이지는 그대로다.
export function SharedFilesShelf({ files }: { files: SharedFile[] }) {
  return (
    <section aria-labelledby="shared-files-title" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <h2 id="shared-files-title" className="font-heading text-heading-4 font-bold text-ink">
          공유 파일
        </h2>
        <p className="text-caption text-mocha">운영자와 회장이 골라 둔 파일입니다.</p>
      </div>
      <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {files.map((file) => (
          <SharedFileCard key={file.id} file={file} />
        ))}
      </ul>
    </section>
  );
}

function SharedFileCard({ file }: { file: SharedFile }) {
  const meta = [file.note, extLabel(file.name), formatBytes(file.size)].filter(Boolean).join(" · ");
  return (
    <li className="min-w-0">
      <a
        href={sharedFileUrl(file.id, "download")}
        download
        className={cn(
          "group flex h-full items-center gap-3 px-3 py-2.5 transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          SHEET,
        )}
      >
        <SharedThumb id={file.id} name={file.name} show={file.has_thumbnail} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="line-clamp-2 text-body-sm font-medium wrap-anywhere text-ink">{file.name}</span>
          <span className="truncate text-caption text-mocha tabular-nums">{meta}</span>
        </span>
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground"
        >
          <Download className="size-4" />
        </span>
        <span className="sr-only">내려받기</span>
      </a>
    </li>
  );
}

// next/image without its optimizer: the thumbnail sits behind the login proxy, so the
// browser must fetch it with its own cookie. A broken picture falls back to the icon.
// 관리 → 공유 파일 uses it too, so the owner sees the same picture 집행부 get.
// 최적화기 없는 next/image: 미리 보기는 로그인 프록시 뒤에 있어 브라우저가 제 쿠키로
// 받아야 한다. 그림을 못 불러오면 아이콘으로 바꾼다.
// 관리 → 공유 파일도 써서 운영자가 집행부와 같은 그림을 본다.
export function SharedThumb({ id, name, show }: { id: string; name: string; show: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!show || failed) return <FormatIcon name={name} className="size-10" />;
  return (
    <Image
      src={sharedFileUrl(id, "thumbnail")}
      alt=""
      width={40}
      height={40}
      unoptimized
      onError={() => setFailed(true)}
      className="size-10 shrink-0 rounded-lg bg-surface object-cover"
    />
  );
}
