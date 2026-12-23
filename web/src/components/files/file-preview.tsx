"use client";

import { useEffect, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { LockKeyhole, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { FileEntry, FilePreview } from "@/types/files";
import { shownLocator } from "@/lib/citation-text";
import { FormatIcon, RestrictedBadge, TypePill } from "./file-bits";

type State =
  | { status: "loading" }
  | { status: "ready"; preview: FilePreview }
  | { status: "error"; message: string };

// A right-side panel with the file's ingest description and indexed text pieces
// (운하 2026-12-13: no download; original files stay on the server). Restricted
// files the viewer may not read arrive locked from the API, with no text.
// 오른쪽 창: 파일의 ingest 설명과 색인된 글 조각 (운하 2026-12-13: 다운로드 없음,
// 원본은 서버에만). 볼 수 없는 제한 자료는 API가 잠긴 채 보내고 본문이 없다.
export function FilePreviewPanel({ file, onClose }: { file: FileEntry | null; onClose: () => void }) {
  return (
    <DialogPrimitive.Root open={file !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim/25 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-hairline bg-canvas pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] shadow-xl outline-none sm:max-w-lg data-[state=open]:animate-in data-[state=open]:slide-in-from-right"
        >
          {file && <PanelBody key={file.doc_id} file={file} />}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function PanelBody({ file }: { file: FileEntry }) {
  const state = usePreview(file.doc_id);
  const locked = state.status === "ready" && state.preview.locked;
  return (
    <>
      <header className="flex items-start gap-3 border-b border-hairline-soft px-5 py-4">
        <FormatIcon name={file.source_file} className="mt-0.5" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <DialogPrimitive.Title className="text-body-md font-semibold break-all text-ink">
            {file.source_file}
          </DialogPrimitive.Title>
          <div className="flex flex-wrap items-center gap-1.5 text-caption text-taupe">
            <TypePill docType={file.doc_type} />
            <span>{file.semester ?? "학기 미상"}</span>
            <span aria-hidden>·</span>
            <span>AI 조각 {file.chunk_count}개</span>
            {file.restricted && <RestrictedBadge />}
          </div>
        </div>
        <DialogPrimitive.Close asChild>
          <Button variant="ghost" size="icon-sm" aria-label="닫기" className="-mr-1.5 text-taupe">
            <X className="size-4" />
          </Button>
        </DialogPrimitive.Close>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {state.status === "loading" && <p className="py-10 text-center text-body-sm text-taupe">불러오는 중...</p>}
        {state.status === "error" && (
          <p role="alert" className="rounded-lg bg-semantic-error-soft px-3.5 py-2.5 text-body-sm text-semantic-error">
            {state.message}
          </p>
        )}
        {locked && (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <LockKeyhole aria-hidden className="size-6 text-taupe" />
            <p className="text-body-sm font-semibold text-ink">열람 제한</p>
            <p className="max-w-xs text-body-sm text-taupe">
              민감 정보가 있어 볼 수 있는 사람만 내용을 봅니다. 필요하면 운영자나 회장에게 물어봐 주세요.
            </p>
          </div>
        )}
        {state.status === "ready" && !locked && <PreviewContent preview={state.preview} />}
      </div>

      <footer className="flex items-center justify-between gap-3 border-t border-hairline-soft px-5 py-3">
        <p className="text-caption text-taupe">원본 파일은 서버에만 보관합니다.</p>
        <DialogPrimitive.Close asChild>
          <Button variant="outline" size="sm">
            닫기
          </Button>
        </DialogPrimitive.Close>
      </footer>
    </>
  );
}

function PreviewContent({ preview }: { preview: FilePreview }) {
  return (
    <div className="flex flex-col gap-5">
      {preview.description && (
        <section aria-labelledby="preview-description" className="rounded-xl bg-surface/80 px-4 py-3">
          <h3
            id="preview-description"
            className="mb-1 flex items-center gap-1.5 text-caption-bold text-mocha"
          >
            <Sparkles aria-hidden className="size-3.5" />
            AI 설명
          </h3>
          <p className="text-body-sm text-ink text-pretty">{preview.description}</p>
        </section>
      )}
      <section aria-labelledby="preview-pieces" className="flex flex-col gap-2">
        <h3 id="preview-pieces" className="text-caption-bold text-mocha">
          색인된 내용 · {preview.chunks.length}조각
        </h3>
        <ol className="flex flex-col divide-y divide-hairline-soft">
          {preview.chunks.map((chunk) => (
            <li key={chunk.index} className="flex flex-col gap-1 py-3 first:pt-0">
              <span className="text-micro text-taupe">
                {chunk.index + 1}번 조각{shownLocator(chunk.locator) ? ` · ${shownLocator(chunk.locator)}` : ""}
              </span>
              <p className="text-body-sm break-words whitespace-pre-wrap text-ink">{chunk.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function usePreview(docId: string): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let ignore = false;
    fetch(`/api/files/${encodeURIComponent(docId)}`)
      .then(async (response) => {
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(body?.error?.message ?? "미리 보기를 불러오지 못했습니다.");
        }
        return (await response.json()) as FilePreview;
      })
      .then((preview) => !ignore && setState({ status: "ready", preview }))
      .catch((error: unknown) => {
        if (!ignore) {
          setState({
            status: "error",
            message: error instanceof Error ? error.message : "미리 보기를 불러오지 못했습니다.",
          });
        }
      });
    return () => {
      ignore = true;
    };
  }, [docId]);
  return state;
}
