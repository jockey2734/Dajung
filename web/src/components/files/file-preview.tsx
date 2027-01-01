"use client";

import { useEffect, useState, type ComponentProps } from "react";
import ReactMarkdown, { type Components, type ExtraProps, type Options } from "react-markdown";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Download, ImageIcon, LockKeyhole, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { FileEntry, FilePreview, FilePreviewChunk } from "@/types/files";
import { readableLocator } from "@/lib/citation-text";
import { extLabel, formatBytes, originalDownloadUrl } from "@/lib/files-view";
import { MARKDOWN_COMPONENTS, MARKDOWN_PLUGINS } from "@/lib/markdown";
import { FormatIcon, RestrictedBadge, TypePill } from "./file-bits";

type State =
  | { status: "loading" }
  | { status: "ready"; preview: FilePreview }
  | { status: "error"; message: string };

// A right-side panel with the file's overview and indexed text pieces. The overview says
// what the whole document is; each piece is led by the sentence that says what it is
// within the document, and its text is shown as Markdown (운하 2027-01-01).
// Restricted files the viewer may not read arrive locked from the API, with no text.
// Since 2026-12-25 the footer offers the original (운하 reversed the 2026-12-13
// "no download" for 집행부 and up: "Staffs are insider, not outsider.", ADR-042).
// 오른쪽 창: 파일 요약과 색인된 글 조각. 요약은 문서 전체가 무엇인지 말하고, 조각마다
// 문서에서 어떤 부분인지 한 문장이 앞에 오며, 글은 마크다운으로 보인다 (운하 2027-01-01).
// 볼 수 없는 제한 자료는 API가 잠긴
// 채 보내고 본문이 없다. 2026-12-25부터 아래 줄에서 원본을 받는다 (운하가 집행부
// 이상에게 2026-12-13의 "다운로드 없음"을 뒤집음, ADR-042).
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
        <OriginalDownload state={state} />
        <DialogPrimitive.Close asChild>
          <Button variant="outline" size="sm">
            닫기
          </Button>
        </DialogPrimitive.Close>
      </footer>
    </>
  );
}

// The original, only when the API says it may go out. A plain link rather than fetch
// and a blob: the browser streams big files itself, and the login cookie stays in this
// window, which the iPhone home-screen app needs (a new tab there has no login).
// Curated notes and missing files get a one-line reason; locked files get nothing.
// 원본은 API가 내보내도 된다고 할 때만. fetch와 blob 대신 보통 링크를 쓴다: 큰 파일은
// 브라우저가 직접 흘려받고, 로그인 쿠키가 이 창에 그대로 남는다 (아이폰 홈 화면 앱에서
// 새 탭은 로그인이 없다). 정리 노트와 없는 파일은 이유 한 줄, 잠긴 파일은 아무것도 없다.
function OriginalDownload({ state }: { state: State }) {
  if (state.status !== "ready" || state.preview.locked) return <span />;
  const { preview } = state;
  if (preview.curated) {
    return <p className="text-caption text-mocha">정리 노트는 앱에서 바로 읽습니다.</p>;
  }
  if (preview.downloadable === undefined) return <span />;
  if (!preview.downloadable) {
    return <p className="text-caption text-mocha">서버에서 원본 파일을 찾지 못했습니다. 운영자에게 알려 주세요.</p>;
  }
  const size = preview.file_size == null ? null : formatBytes(preview.file_size);
  const meta = [extLabel(preview.source_file), size].filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Button asChild size="sm">
        <a href={originalDownloadUrl(preview.doc_id)} download>
          <Download aria-hidden className="size-3.5" />
          원본 내려받기
        </a>
      </Button>
      {meta && <span className="truncate text-caption text-mocha tabular-nums">{meta}</span>}
    </div>
  );
}

// Indexed text is the parser's Markdown, so it is shown as Markdown: tables, bold and
// headings read as in the original instead of as raw marks (운하 2027-01-01).
// 색인된 글은 파서가 만든 마크다운이라 마크다운으로 보여 준다: 표·굵은 글씨·제목이 기호
// 그대로가 아니라 원본처럼 읽힌다 (운하 2027-01-01).
function PieceLink({ href, children }: ComponentProps<"a"> & ExtraProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="rounded-sm text-primary underline underline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
    </a>
  );
}

// Pictures are not indexed, so the text only holds where one was. A small mark says so
// instead of a broken image; the picture's own description, when it has one, is the tooltip.
// 그림은 색인하지 않아서 글에는 그림이 있던 자리만 남는다. 깨진 그림 대신 작은 표시를 두고,
// 그림에 설명이 있으면 말풍선으로 보인다.
function PiecePicture({ alt }: ComponentProps<"img"> & ExtraProps) {
  return (
    <span
      title={alt || undefined}
      className="inline-flex items-center gap-1 rounded-sm bg-surface px-1.5 py-0.5 align-middle text-micro text-mocha"
    >
      <ImageIcon aria-hidden className="size-3" />
      그림
    </span>
  );
}

// The parsers write a line break inside a table cell as <br> and underlined text as <u>.
// react-markdown shows raw HTML as plain characters, so <br> becomes a real break and the
// <u> marks are dropped (their text stays).
// 파서는 표 칸 안의 줄바꿈을 <br>로, 밑줄 글을 <u>로 쓴다. react-markdown은 HTML을 글자
// 그대로 보여 주므로 <br>는 진짜 줄바꿈으로 바꾸고 <u> 표시는 뺀다 (안의 글은 남는다).
type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[] };

const LINE_BREAK_TAG = /^<br\s*\/?>$/i;
const UNDERLINE_TAG = /^<\/?u>$/i;

function tidyParserHtml(node: MarkdownNode): void {
  for (const child of node.children ?? []) {
    if (child.type !== "html") {
      tidyParserHtml(child);
    } else if (LINE_BREAK_TAG.test(child.value ?? "")) {
      child.type = "break";
      delete child.value;
    } else if (UNDERLINE_TAG.test(child.value ?? "")) {
      child.type = "text";
      child.value = "";
    }
  }
}

function remarkParserHtml() {
  return (tree: MarkdownNode) => tidyParserHtml(tree);
}

const PIECE_PLUGINS: NonNullable<Options["remarkPlugins"]> = [...MARKDOWN_PLUGINS, remarkParserHtml];

// A line break leaves the Markdown step as <br> followed by a newline character. Paragraphs
// here keep their newlines, so that newline would show as a second, empty line; it is dropped.
// 줄바꿈은 마크다운 단계를 나오면서 <br>와 그 뒤의 줄바꿈 글자가 된다. 여기서는 문단이
// 줄바꿈을 그대로 보여 주므로 그 글자가 빈 줄 하나로 더 보인다. 그래서 뺀다.
type HtmlNode = { type: string; tagName?: string; value?: string; children?: HtmlNode[] };

function dropNewlineAfterBreak(node: HtmlNode): void {
  const children = node.children ?? [];
  children.forEach((child, index) => {
    const next = children[index + 1];
    if (child.type === "element" && child.tagName === "br" && next?.type === "text" && next.value?.startsWith("\n")) {
      next.value = next.value.slice(1);
    }
    dropNewlineAfterBreak(child);
  });
}

function rehypeSingleBreak() {
  return (tree: HtmlNode) => dropNewlineAfterBreak(tree);
}

const PIECE_HTML_PLUGINS: NonNullable<Options["rehypePlugins"]> = [rehypeSingleBreak];

// The panel's own headings are h2 (file name) and h3 (sections), so headings inside a
// piece start at h4 and the outline stays in order.
// 창의 제목이 h2(파일 이름)와 h3(구역)이라, 조각 안의 제목은 h4부터 시작해 차례가 맞는다.
function PieceHeading({ children }: ComponentProps<"h4"> & ExtraProps) {
  return <h4>{children}</h4>;
}

function PieceSubheading({ children }: ComponentProps<"h5"> & ExtraProps) {
  return <h5>{children}</h5>;
}

const PIECE_COMPONENTS: Components = {
  ...MARKDOWN_COMPONENTS,
  a: PieceLink,
  img: PiecePicture,
  h1: PieceHeading,
  h2: PieceHeading,
  h3: PieceSubheading,
  h4: PieceSubheading,
  h5: PieceSubheading,
  h6: PieceSubheading,
};

// One piece's text. Lines inside a paragraph keep their breaks, as plain-text files and
// PDF pages were read line by line. The panel is narrow, so a table fills its width and long
// cells wrap; a table with many columns still scrolls sideways inside its own box.
// 조각 하나의 글. 문단 안의 줄바꿈은 그대로 둔다: 일반 글 파일과 PDF 쪽은 줄 단위로 읽혔다.
// 창이 좁아서 표는 창 너비를 채우고 긴 칸은 줄을 바꾼다. 열이 많은 표는 지금처럼 자기 상자
// 안에서 옆으로 넘긴다.
export function PieceText({ text }: { text: string }) {
  return (
    <div className="markdown-content text-body-sm break-words text-ink [&_.markdown-table_table]:w-full! [&_.markdown-table_td]:min-w-24 [&_p]:whitespace-pre-line">
      <ReactMarkdown remarkPlugins={PIECE_PLUGINS} rehypePlugins={PIECE_HTML_PLUGINS} components={PIECE_COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  );
}

// The line above a piece: where it is (page, slide, sheet) and what it is within the
// document. A file with one piece needs neither a number nor a second description, and a
// sentence the overview box already shows is not repeated; then the piece number stands in.
// 조각 위의 한 줄: 어디인지(쪽·슬라이드·시트)와 문서에서 어떤 부분인지. 조각이 하나인
// 파일에는 번호도 두 번째 설명도 필요 없고, 요약 칸에 이미 보이는 문장은 되풀이하지 않는다.
// 그때는 조각 번호가 대신한다.
function pieceLabel(chunk: FilePreviewChunk, preview: FilePreview): string {
  const single = preview.chunks.length === 1;
  const sentence = (chunk.context ?? "").trim();
  const what =
    !single && sentence && sentence !== (preview.description ?? "").trim()
      ? sentence
      : single
        ? ""
        : `${chunk.index + 1}번 조각`;
  const where = readableLocator(chunk.locator);
  // The sentence follows the place; the old number label leads it.
  // 문장은 위치 뒤에, 옛 번호 이름은 위치 앞에 둔다.
  const parts = what.endsWith("번 조각") ? [what, where] : [where, what];
  return parts.filter(Boolean).join(" · ");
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
          {preview.chunks.map((chunk) => {
            const label = pieceLabel(chunk, preview);
            return (
              <li key={chunk.index} className="flex flex-col gap-1.5 py-3 first:pt-0">
                {label && <p className="text-caption text-pretty text-mocha">{label}</p>}
                <PieceText text={chunk.text} />
              </li>
            );
          })}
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
