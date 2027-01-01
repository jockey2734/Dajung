"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronUp, Download, FileText } from "lucide-react";

import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { CREATED_FILE_LABELS, createdFileUrl, type CreatedFile } from "@/lib/created-file";

type Preview = { state: "idle" | "loading" | "failed" } | { state: "ready"; text: string };

// Same pill as "원본 받기" on a source card, so the two downloads in a chat look alike.
// 근거 카드의 "원본 받기"와 같은 알약. 채팅 안의 두 가지 받기가 같은 모양이다.
const PILL =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-hairline-strong px-2.5 text-caption text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// The card for a file made inside an answer (운하 2027-01-01): title, the day it was
// made, the downloads, and a preview read only when it is opened. Downloads are plain
// links, like "원본 받기": the browser streams the file and the login stays in this
// window (the iPhone home-screen app needs that).
// 답 안에서 만든 파일의 카드 (운하 2027-01-01): 제목, 만든 날, 받기, 그리고 펼칠 때만 읽는
// 미리 보기. 받기는 "원본 받기"처럼 보통 링크다: 파일은 브라우저가 흘려받고 로그인은 이 창에
// 남는다 (아이폰 홈 화면 앱에 필요하다).
export function CreatedFileCard({ file }: { file: CreatedFile }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview>({ state: "idle" });
  const previewId = useId();

  const load = async () => {
    setPreview({ state: "loading" });
    try {
      const res = await fetch(createdFileUrl(file, "md"));
      if (!res.ok) throw new Error("preview failed");
      setPreview({ state: "ready", text: await res.text() });
    } catch {
      setPreview({ state: "failed" });
    }
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && (preview.state === "idle" || preview.state === "failed")) void load();
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-md border border-hairline bg-surface p-3">
      <div className="flex items-start gap-2.5">
        <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-col">
          <p className="font-medium break-words text-ink">{file.title}</p>
          {file.createdOn && <p className="text-caption text-taupe">만든 날 {file.createdOn}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {file.formats.map((format) => (
          <a
            key={format}
            href={createdFileUrl(file, format)}
            download
            aria-label={`${file.title} ${CREATED_FILE_LABELS[format]} 파일 받기`}
            className={PILL}
          >
            <Download aria-hidden className="size-3.5 text-primary" />
            {CREATED_FILE_LABELS[format]}
          </a>
        ))}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={previewId}
          aria-label={`${file.title} 미리 보기`}
          onClick={toggle}
          className={PILL}
        >
          {open ? (
            <ChevronUp aria-hidden className="size-3.5 text-taupe" />
          ) : (
            <ChevronDown aria-hidden className="size-3.5 text-taupe" />
          )}
          미리 보기
        </button>
      </div>
      {open && (
        <div
          id={previewId}
          className="max-h-96 overflow-y-auto rounded-md border border-hairline bg-canvas p-3 text-body-sm text-espresso"
        >
          {preview.state === "ready" ? (
            <div className="markdown-content">
              <AnswerMarkdown content={preview.text} citations={[]} />
            </div>
          ) : (
            <p className="text-caption text-taupe" role={preview.state === "failed" ? "alert" : "status"}>
              {preview.state === "failed" ? "미리 보기를 불러오지 못했어요." : "불러오는 중이에요."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
