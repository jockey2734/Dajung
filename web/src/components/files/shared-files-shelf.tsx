"use client";

import { useState } from "react";
import Image from "next/image";
import { Download, Maximize2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { extLabel, formatBytes, sharedFileUrl } from "@/lib/files-view";
import { cn } from "@/lib/utils";
import type { SharedFile } from "@/types/files";
import { FormatIcon, SHEET } from "./file-bits";

// Files outside the list that the owner or 회장 picked by hand — the logo, Hangul forms —
// on top of 자료 for 집행부 and up (ADR-042, 운하 2026-12-25). Each card, in the list's sheet
// material, is the download link itself; a picture's card opens it large instead.
// The parent renders it only when something is shared, so the page is unchanged until then.
// 운영자나 회장이 하나씩 고른 목록 밖 파일(로고, 한글 서식)을 자료 위쪽에 둔다 (ADR-042,
// 운하 2026-12-25). 목록과 같은 시트 재질의 카드 자체가 내려받기 링크이고, 그림 카드는
// 대신 그림을 크게 연다. 공유한 것이 있을 때만 부모가 그리므로 그 전까지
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

const CARD =
  "group flex h-full w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// A picture opens large first (운하 2027-01-01); any other file downloads at once.
// 그림은 먼저 크게 열고 (운하 2027-01-01), 다른 파일은 바로 내려받는다.
// Chat answers show the same card (components/chat/answer-files.tsx).
// 채팅 답도 같은 카드를 쓴다 (components/chat/answer-files.tsx).
export function SharedFileCard({ file }: { file: SharedFile }) {
  const meta = [file.note, extLabel(file.name), formatBytes(file.size)].filter(Boolean).join(" · ");
  const Icon = file.has_thumbnail ? Maximize2 : Download;
  const body = (
    <>
      <SharedThumb id={file.id} name={file.name} show={file.has_thumbnail} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-body-sm font-medium wrap-anywhere text-ink">{file.name}</span>
        <span className="truncate text-caption text-mocha tabular-nums">{meta}</span>
      </span>
      <span
        aria-hidden
        className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground"
      >
        <Icon className="size-4" />
      </span>
      <span className="sr-only">{file.has_thumbnail ? "크게 보기" : "내려받기"}</span>
    </>
  );
  return (
    <li className="min-w-0">
      {file.has_thumbnail ? (
        <Dialog>
          <DialogTrigger className={cn(CARD, SHEET)}>{body}</DialogTrigger>
          <PictureDialog file={file} meta={meta} />
        </Dialog>
      ) : (
        <a href={sharedFileUrl(file.id, "download")} download className={cn(CARD, SHEET)}>
          {body}
        </a>
      )}
    </li>
  );
}

// The picture on a light mat in both themes, since a logo with a clear background is
// drawn for light paper. The server sends a shrunk copy; the button sends the original.
// 밝은 화면에서도 어두운 화면에서도 밝은 바탕에 둔다. 배경이 투명한 로고는 밝은 종이에
// 맞춰 그려졌기 때문이다. 서버는 줄인 사본을 보내고, 버튼은 원본을 보낸다.
function PictureDialog({ file, meta }: { file: SharedFile; meta: string }) {
  return (
    <DialogContent aria-describedby={undefined} className="sm:max-w-3xl">
      <DialogHeader className="pr-8">
        <DialogTitle className="wrap-anywhere">{file.name}</DialogTitle>
      </DialogHeader>
      <LargePicture file={file} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 text-caption wrap-anywhere text-mocha tabular-nums">{meta}</p>
        <Button asChild>
          <a href={sharedFileUrl(file.id, "download")} download>
            <Download aria-hidden className="size-4" />
            원본 내려받기
          </a>
        </Button>
      </div>
    </DialogContent>
  );
}

// Mounted with the open dialog, so each opening starts from "불러오는 중".
// 창이 열릴 때 마운트되므로 열 때마다 "불러오는 중"에서 시작한다.
function LargePicture({ file }: { file: SharedFile }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  return (
    <div className="relative grid h-[55dvh] place-items-center overflow-hidden rounded-lg bg-prop-paper">
      {state === "failed" ? (
        <p role="alert" className="m-4 rounded-lg bg-canvas px-3.5 py-2.5 text-body-sm text-ink">
          그림을 불러오지 못했습니다. 원본은 내려받을 수 있습니다.
        </p>
      ) : (
        <>
          {state === "loading" && (
            <p role="status" className="rounded-lg bg-canvas px-3.5 py-2.5 text-body-sm text-mocha">
              불러오는 중…
            </p>
          )}
          <Image
            src={sharedFileUrl(file.id, "preview")}
            alt={file.note ? `${file.name}, ${file.note}` : file.name}
            fill
            unoptimized
            onLoad={() => setState("ready")}
            onError={() => setState("failed")}
            className="object-contain p-2"
          />
        </>
      )}
    </div>
  );
}

// next/image without its optimizer: the thumbnail sits behind the login proxy, so the
// browser must fetch it with its own cookie. A broken picture falls back to the icon.
// 관리 → 공유 파일 uses it too, so the owner sees the same picture 집행부 get.
// 최적화기 없는 next/image: 미리 보기는 로그인 프록시 뒤에 있어 브라우저가 제 쿠키로
// 받아야 한다. 그림을 못 불러오면 아이콘으로 바꾼다.
// 관리 → 공유 파일도 써서 운영자가 집행부와 같은 그림을 본다.
export function SharedThumb({ id, name, show }: { id: string; name: string; show: boolean }) {
  return <PictureThumb src={show ? sharedFileUrl(id, "thumbnail") : null} name={name} />;
}

// Lazy, so a folder with many pictures asks only for the ones on screen.
// 지연 로딩이라 그림이 많은 폴더도 화면에 보이는 것만 부른다.
export function PictureThumb({ src, name }: { src: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (src === null || failed) return <FormatIcon name={name} className="size-10" />;
  return (
    <Image
      src={src}
      alt=""
      width={40}
      height={40}
      unoptimized
      loading="lazy"
      onError={() => setFailed(true)}
      className="size-10 shrink-0 rounded-lg bg-prop-paper object-cover"
    />
  );
}
