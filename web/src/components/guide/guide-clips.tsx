"use client";

import { useState } from "react";
import Image from "next/image";
import { Play } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { GuideClip } from "@/lib/guide";
import { cn } from "@/lib/utils";

const BASE = "/media/guide";

// jsdom and some embedded browsers have no matchMedia: then motion is allowed.
// jsdom과 일부 내장 브라우저에는 matchMedia가 없다: 그때는 움직임을 허용한다.
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// Short phone clips of the real app inside a guide section: a small tile per clip that
// opens the clip large in a dialog, so the phone's text is readable (운하 2026-12-24).
// Nothing plays or downloads until a tile is pressed.
// 이용 안내 섹션 안의 실제 앱 휴대폰 영상: 영상마다 작은 타일, 누르면 대화상자에서 크게
// 열려 휴대폰 글씨가 읽힌다 (운하 2026-12-24). 타일을 누르기 전에는 재생도 내려받기도 없다.
export function GuideClips({ clips, className }: { clips: GuideClip[]; className?: string }) {
  return (
    <ul data-guide-clips="" className={cn("flex flex-wrap gap-2", className)}>
      {clips.map((clip) => (
        <li key={clip.file} className="max-sm:w-full">
          <ClipTile clip={clip} />
        </li>
      ))}
    </ul>
  );
}

function ClipTile({ clip }: { clip: GuideClip }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        {/* z-10 lifts the tile above the section's full-row link overlay (::after).
            z-10은 섹션 전체를 덮는 링크 덮개(::after) 위로 타일을 올린다. */}
        <button
          type="button"
          data-guide-clip={clip.file}
          className="relative z-10 flex items-center gap-3 rounded-xl max-sm:w-full border border-hairline bg-canvas p-1.5 pr-4 text-left transition-colors hover:border-hairline-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span className="relative block h-[5.375rem] w-10 shrink-0 overflow-hidden rounded-md bg-band-dark">
            {/* unoptimized: no sharp in the standalone image (see rag-progress.tsx); the
                thumbnail is its own 128px file instead.
                unoptimized: standalone 이미지에 sharp가 없다 (rag-progress.tsx 참고). 대신
                썸네일을 128px 파일로 따로 둔다. */}
            <Image
              src={`${BASE}/${clip.file}-thumb.jpg`}
              alt=""
              width={40}
              height={86}
              unoptimized
              className="size-full object-cover object-top"
            />
            <span aria-hidden className="absolute inset-0 grid place-items-center">
              <span className="grid size-6 place-items-center rounded-full bg-band-dark/75 text-white">
                <Play className="ml-px size-3 fill-current" />
              </span>
            </span>
          </span>
          <span className="flex flex-col gap-0.5">
            <span className="text-body-sm font-semibold text-ink">{clip.title}</span>
            {/* The space keeps the button's name readable: "… 보기 14초 영상".
                공백이 있어야 버튼 이름이 "… 보기 14초 영상"으로 읽힌다. */}{" "}
            <span className="text-caption text-taupe">{clip.seconds}초 영상</span>
          </span>
        </button>
      </DialogTrigger>
      {/* w-max, not w-auto: the box is centred with left:50%, so a shrink-to-fit width would
          only get half the screen and squeeze the phone clip. max-w still caps it; on phones
          the box may use the full height. From sm it may take 94% of the height (85% elsewhere), so
          the clip is big enough to read on a laptop.
          w-auto가 아니라 w-max: 상자가 left:50%로 가운데 놓여 맞춤 너비는 화면 절반만 받아
          휴대폰 영상을 짓눌렀다. max-w가 여전히 상한이다. 휴대폰에서는 화면 높이를 다 쓸 수 있다.
          sm부터는 높이의 94%까지(다른 곳은 85%) 써서 노트북에서도 글씨가 읽힐 만큼 크다. */}
      <DialogContent className="w-max justify-items-center sm:max-h-[94dvh] sm:max-w-[26rem] max-sm:max-h-[calc(100dvh-1rem)]">
        <DialogHeader className="justify-self-stretch pr-8">
          <DialogTitle>{clip.title}</DialogTitle>
          <DialogDescription>소리 없는 휴대폰 화면이에요. 자막이 단계를 알려 줘요.</DialogDescription>
        </DialogHeader>
        <ClipVideo clip={clip} />
      </DialogContent>
    </Dialog>
  );
}

// Mounted only while the dialog is open, so the video loads on demand. Opening is the
// reader's own press, so it plays at once and loops; with reduced motion it waits for play.
// 대화상자가 열려 있을 때만 붙어 영상은 그때 내려받는다. 여는 것은 읽는 사람이 직접 누른
// 것이라 바로 재생하고 되풀이한다. 움직임 줄이기에서는 재생을 누를 때까지 기다린다.
function ClipVideo({ clip }: { clip: GuideClip }) {
  const [still] = useState(prefersReducedMotion);
  const src = `${BASE}/${clip.file}`;
  return (
    <video
      data-guide-video={clip.file}
      src={`${src}.mp4`}
      poster={`${src}-poster.jpg`}
      controls
      muted
      playsInline
      autoPlay={!still}
      loop={!still}
      preload={still ? "metadata" : "auto"}
      className="block aspect-[720/1558] h-[calc(94dvh-6rem)] max-h-[48rem] w-auto rounded-[1.375rem] border-[5px] border-band-dark bg-band-dark max-sm:h-[calc(100dvh-9rem)]"
    >
      <track kind="captions" src={`${src}.vtt`} srcLang="ko" label="한국어" default />
    </video>
  );
}
