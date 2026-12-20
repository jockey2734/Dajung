import ReactMarkdown from "react-markdown";
import { MARKDOWN_COMPONENTS, MARKDOWN_PLUGINS } from "@/lib/markdown";

// The note as answers show Markdown (same .markdown-content styles as chat).
// 답변과 같은 모양으로 보는 노트 (채팅과 같은 .markdown-content 스타일).
export function NotePreview({ body, label }: { body: string; label: string }) {
  return (
    <div
      role="region"
      aria-label={label}
      className="markdown-content rounded-md border border-hairline bg-canvas px-4 py-3 text-body-sm text-ink"
    >
      {body.trim() ? <ReactMarkdown remarkPlugins={MARKDOWN_PLUGINS} components={MARKDOWN_COMPONENTS}>{body}</ReactMarkdown> : <p className="text-taupe">빈 노트</p>}
    </div>
  );
}
