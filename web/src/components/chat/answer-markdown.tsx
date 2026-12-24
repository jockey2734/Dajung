"use client";

import { createContext, useContext, type ComponentProps } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import { CitationBadge } from "@/components/chat/citation-badge";
import { MARKDOWN_COMPONENTS, MARKDOWN_PLUGINS } from "@/lib/markdown";
import type { Citation, CitationFeedbackControls, DocCitation } from "@/lib/chat-types";

// cite.py strips out-of-range [n] markers and lists only the sources the answer
// used, in first-appearance order, each carrying its `marker` — so a badge must be
// found by marker, never by position (2026-12-05: position lookup showed [3] as
// source 5). We rewrite `[n]` to `[n](#cite-n)` before handing the string to
// react-markdown so a normal markdown pass can render bold/lists/etc. around them,
// then swap the `a` element for a CitationBadge in `components` below — avoids a
// bespoke markdown parser just for inline citation markers.
// cite.py는 범위 밖 [n] 마커를 지우고, 답이 쓴 출처만 처음 나온 순서로 각자의
// `marker`와 함께 준다 — 그래서 배지는 위치가 아니라 marker로 찾아야 한다
// (2026-12-05: 위치로 찾아 [3]이 5번 자료로 보였다). react-markdown에 넘기기 전에
// `[n]`을 `[n](#cite-n)`으로 바꿔 굵게/목록 등이 주변에 있어도 일반 마크다운 패스로
// 처리되게 하고, 아래 `components`에서 `a`를 CitationBadge로 치환한다 — 인용 마커
// 하나 때문에 별도 마크다운 파서를 만들 필요가 없다.
function withCitationLinks(content: string): string {
  // "[1] [2]" → "[1][2]" first, so neighbouring badges form one tight group.
  // 먼저 "[1] [2]"를 "[1][2]"로 — 이웃한 배지가 한 묶음으로 붙는다.
  // Then "[2] ." → "[2].": no gap between a badge and the punctuation after it
  // (운하 2026-12-15).
  // 그다음 "[2] ."를 "[2]."로 — 배지와 뒤따르는 문장 부호 사이 빈칸을 없앤다
  // (운하 2026-12-15).
  return content
    .replace(/(\[\d+\])[ \t]+(?=\[\d+\])/g, "$1")
    .replace(/(\[\d+\])[ \t]+(?=[.,!?;:)。、])/g, "$1")
    .replace(/\[(\d+)\]/g, "[$1](#cite-$1)");
}

function docCitationFor(citations: Citation[], marker: number): DocCitation | undefined {
  // Web citations carry no marker and never pair with an inline [n] — only
  // doc-shaped items (kind absent = pre-S26 doc row) become badges.
  // 웹 인용은 marker가 없고 인라인 [n]과 짝지어지지 않는다 — doc 형태
  // 항목(kind 부재 = S26 이전 doc 행)만 배지가 된다.
  return citations.find((c): c is DocCitation => c.kind !== "web" && c.marker === marker);
}

// The answer's sources and its “안 맞아요” controls, for the link renderer below.
// 답의 출처와 “안 맞아요” 컨트롤. 아래 링크 렌더러가 읽는다.
const CitationContext = createContext<{
  citations: Citation[];
  citationFeedback?: CitationFeedbackControls;
}>({ citations: [] });

// One fixed link renderer for every answer (2026-12-24). react-markdown uses
// `components.a` as the element type, so the old per-render function remounted every
// [n] badge whenever the chat re-rendered: saving “안 맞아요” (or follow-up chips
// arriving) closed the open source card under the finger. A fixed component keeps
// the badge, and its open card, across re-renders; the data comes through context.
// 모든 답이 쓰는 고정 링크 렌더러 하나 (2026-12-24). react-markdown은 `components.a`를
// 요소 타입으로 쓰므로, 렌더마다 새로 만든 예전 함수는 채팅이 다시 그려질 때마다 모든
// [n] 배지를 다시 마운트했다. “안 맞아요” 저장(이나 후속 질문 칩 도착)이 손가락 아래 열린
// 출처 카드를 닫았다. 고정 컴포넌트는 배지와 열린 카드를 그대로 두고, 데이터는 컨텍스트로 받는다.
function CitationLink({ href, children }: ComponentProps<"a"> & ExtraProps) {
  const { citations, citationFeedback } = useContext(CitationContext);
  const match = href?.match(/^#cite-(\d+)$/);
  if (match) {
    const citation = docCitationFor(citations, Number(match[1]));
    // A marker with no source stays plain text — a "#cite-n" link leads nowhere.
    // 출처 없는 마커는 글자로 둔다 — "#cite-n" 링크는 갈 곳이 없다.
    return citation ? (
      <CitationBadge
        citation={citation}
        markedWrong={citationFeedback?.marked.includes(citation.marker)}
        onMarkWrong={citationFeedback ? () => citationFeedback.onToggle(citation.marker) : undefined}
      />
    ) : (
      <>[{match[1]}]</>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

const ANSWER_COMPONENTS: Components = { ...MARKDOWN_COMPONENTS, a: CitationLink };

// An answer as chat shows it: markdown with [n] badges. Shared by the chat and the
// operator's 피드백 tab (2026-12-13).
// 채팅이 보여 주는 그대로의 답: 마크다운과 [n] 배지. 채팅과 운영자 피드백 탭이 같이 쓴다
// (2026-12-13).
export function AnswerMarkdown({
  content,
  citations,
  citationFeedback,
}: {
  content: string;
  citations: Citation[];
  citationFeedback?: CitationFeedbackControls;
}) {
  return (
    <CitationContext.Provider value={{ citations, citationFeedback }}>
      <ReactMarkdown remarkPlugins={MARKDOWN_PLUGINS} components={ANSWER_COMPONENTS}>
        {withCitationLinks(content)}
      </ReactMarkdown>
    </CitationContext.Provider>
  );
}
