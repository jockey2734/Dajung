"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import { useState } from "react";
import { Globe, ThumbsDown, ThumbsUp } from "lucide-react";
import { FeedbackReasonBox } from "@/components/chat/feedback-reason-box";
import { Button } from "@/components/ui/button";
import { RagProgress } from "@/components/chat/rag-progress";
import { RoutePill } from "@/components/chat/route-pill";
import { CitationBadge } from "@/components/chat/citation-badge";
import { PaidBadge } from "@/components/chat/paid-badge";
import { formatRelativeTime } from "@/lib/relative-time";
import { cn } from "@/lib/utils";
import {
  isPersistedMessageId,
  type ChatMessage,
  type Citation,
  type DocCitation,
  type FallbackMode,
  type RagStage,
  type WebCitation,
} from "@/lib/chat-types";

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
  return content.replace(/(\[\d+\])[ \t]+(?=\[\d+\])/g, "$1").replace(/\[(\d+)\]/g, "[$1](#cite-$1)");
}

function docCitationFor(citations: Citation[], marker: number): DocCitation | undefined {
  // Web citations carry no marker and never pair with an inline [n] — only
  // doc-shaped items (kind absent = pre-S26 doc row) become badges.
  // 웹 인용은 marker가 없고 인라인 [n]과 짝지어지지 않는다 — doc 형태
  // 항목(kind 부재 = S26 이전 doc 행)만 배지가 된다.
  return citations.find((c): c is DocCitation => c.kind !== "web" && c.marker === marker);
}

function citationComponents(citations: Citation[]): Components {
  return {
    a({ href, children }) {
      const match = href?.match(/^#cite-(\d+)$/);
      if (match) {
        const citation = docCitationFor(citations, Number(match[1]));
        // A marker with no source stays plain text — a "#cite-n" link leads nowhere.
        // 출처 없는 마커는 글자로 둔다 — "#cite-n" 링크는 갈 곳이 없다.
        return citation ? <CitationBadge citation={citation} /> : <>[{match[1]}]</>;
      }
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    },
  };
}

// webapp-spec S27: kind:"web" sources render as an external-link list,
// visually distinct from doc badges (globe icon, soft background). The
// disclaimer line comes inside the answer body from the backend — nothing
// duplicated here.
// webapp-spec S27: kind:"web" 출처는 외부 링크 리스트로, doc 배지와 시각
// 구분(지구본 아이콘·연한 배경). 디스클레이머 문구는 백엔드가 답변 본문에
// 넣어 보내므로 여기서 중복 표기하지 않는다.
function WebSourceList({ citations }: { citations: WebCitation[] }) {
  return (
    <ul className="flex flex-col gap-1 rounded-md border border-hairline bg-surface p-2.5">
      {citations.map((citation) => (
        <li key={citation.url}>
          <a
            href={citation.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-body-sm text-mocha underline-offset-2 hover:underline"
          >
            <Globe aria-hidden className="size-3.5 shrink-0" />
            {citation.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

// webapp-spec S27: rendered under the offer message from the live stream.
// One click disables both buttons; `locked` additionally disables them while
// any other stream is in flight so a stale offer can't start a second
// concurrent turn.
// webapp-spec S27: 라이브 스트림의 제안 메시지 아래에 렌더된다. 한 번
// 클릭하면 두 버튼 모두 비활성. `locked`는 다른 스트림 진행 중에도
// 비활성화해, 지난 제안이 동시 턴을 하나 더 만들지 못하게 한다.
function OfferButtons({
  consumed,
  locked,
  onPick,
}: {
  consumed: boolean;
  locked: boolean;
  onPick: (mode: FallbackMode) => void;
}) {
  const disabled = consumed || locked;
  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => onPick("web")}>
        웹에서 검색
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onPick("plain")}>
        그냥 답변 받기
      </Button>
    </div>
  );
}

// webapp-spec S14: 👍/👎, same-button re-click clears the vote. Always
// faintly visible (not hover-only) so a returning user sees their prior vote
// without hovering. Only rendered for `status === "done"` messages with a
// real (non-turn-local) id — see isPersistedMessageId.
// webapp-spec S14: 👍/👎, 같은 버튼 재클릭은 투표 취소. hover 전용이 아니라
// 항상 흐리게 보여, 재방문 사용자가 hover 없이도 이전 투표를 볼 수 있게 한다.
// `status === "done"`이고 실제(턴 로컬 아닌) id를 가진 메시지에만 렌더된다
// — isPersistedMessageId 참고.
function FeedbackButtons({
  rating,
  onPick,
}: {
  rating: -1 | 1 | null | undefined;
  onPick: (rating: -1 | 1) => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="좋아요"
        aria-pressed={rating === 1}
        className={cn("opacity-60 hover:opacity-100", rating === 1 && "text-primary opacity-100")}
        onClick={() => onPick(1)}
      >
        <ThumbsUp className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="싫어요"
        aria-pressed={rating === -1}
        className={cn("opacity-60 hover:opacity-100", rating === -1 && "text-primary opacity-100")}
        onClick={() => onPick(-1)}
      >
        <ThumbsDown className="size-3.5" />
      </Button>
    </div>
  );
}

// webapp-spec S29: relative time under the user bubble / in the assistant
// footer row. Missing or unparseable createdAt → render nothing (guarded here
// too, not only in the mapper — an invalid value would otherwise print
// "NaN.NaN.NaN"). `text-muted-foreground`, not `text-muted` — `--color-muted`
// is the cream surface tone (#FBF4E0), unreadable as text on canvas.
// webapp-spec S29: user 말풍선 아래 / assistant 푸터 줄에 상대시각. createdAt이
// 없거나 해석 불가면 아무것도 렌더하지 않는다 (매퍼만이 아니라 여기서도 가드 —
// 잘못된 값은 "NaN.NaN.NaN"으로 찍힌다). `text-muted`가 아닌
// `text-muted-foreground` — `--color-muted`는 크림 표면색(#FBF4E0)이라 canvas
// 위 글자로는 읽히지 않는다.
function MessageTime({ createdAt }: { createdAt?: string }) {
  if (!createdAt || Number.isNaN(Date.parse(createdAt))) return null;
  return (
    <time dateTime={createdAt} className="text-caption text-muted-foreground">
      {formatRelativeTime(createdAt)}
    </time>
  );
}

function ErrorCard({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-semantic-error bg-semantic-error-soft p-4 text-body-sm text-semantic-error">
      <p>{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="w-fit" onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </div>
  );
}

export function MessageList({
  messages,
  ragLabel,
  ragStage = null,
  onRetry,
  onFeedback,
  onFeedbackReason,
  onAcceptOffer,
  offerLocked = false,
}: {
  messages: ChatMessage[];
  ragLabel?: string | null;
  ragStage?: RagStage | null;
  onRetry?: (messageId: string) => void;
  onFeedback?: (messageId: string, rating: -1 | 1) => void;
  // Saves the optional reason after a 👎; resolves to whether it was saved.
  // 👎 뒤 선택 이유를 저장하고, 저장됐는지 돌려준다.
  onFeedbackReason?: (messageId: string, comment: string) => Promise<boolean>;
  onAcceptOffer?: (messageId: string, mode: FallbackMode) => void;
  offerLocked?: boolean;
}) {
  // The answer whose "why 👎" box is open; a new 👎 opens it, undoing 👎 closes it.
  // "왜 👎" 상자가 열린 답. 새 👎가 열고, 👎를 취소하면 닫힌다.
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4">
      {messages.map((message) => {
        if (message.role === "user") {
          return (
            <div key={message.id} className="flex flex-col items-end gap-1">
              <div className="max-w-[85%] rounded-lg bg-primary-soft sm:max-w-[75%] px-4 py-2.5 text-body text-ink">
                {message.content}
              </div>
              <MessageTime createdAt={message.createdAt} />
            </div>
          );
        }

        if (message.status === "error") {
          return (
            <div key={message.id} className="flex justify-start">
              <div className="max-w-[85%] sm:max-w-[75%]">
                <ErrorCard
                  message={message.errorMessage ?? "응답 생성 중 오류가 발생했습니다."}
                  onRetry={onRetry ? () => onRetry(message.id) : undefined}
                />
              </div>
            </div>
          );
        }

        if (message.status === "streaming" && message.content === "") {
          return (
            <div key={message.id} className="flex justify-start">
              <RagProgress
                label={ragLabel ?? "질문을 분류하고 있어요"}
                stage={ragStage}
                startedAt={message.createdAt}
              />
            </div>
          );
        }

        const webCitations = (message.citations ?? []).filter(
          (citation): citation is WebCitation => citation.kind === "web",
        );
        const showFeedback = Boolean(onFeedback) && message.status === "done" && isPersistedMessageId(message.id);

        return (
          <div key={message.id} className="flex justify-start">
            <div
              className={cn(
                "flex max-w-[92%] flex-col gap-2 rounded-lg border border-card-border bg-canvas p-3.5 sm:max-w-[75%] sm:p-4 text-body text-espresso",
              )}
            >
              {message.route && <RoutePill route={message.route} />}
              <div className="markdown-content">
                <ReactMarkdown components={citationComponents(message.citations ?? [])}>
                  {withCitationLinks(message.content)}
                </ReactMarkdown>
              </div>
              {webCitations.length > 0 && <WebSourceList citations={webCitations} />}
              {onAcceptOffer && message.status === "done" && message.offer === "web_search" && (
                <OfferButtons
                  consumed={message.offerConsumed === true}
                  locked={offerLocked}
                  onPick={(mode) => onAcceptOffer(message.id, mode)}
                />
              )}
              {/* The footer mounts once, on done — time and feedback buttons
                  together — instead of a lone "방금" during streaming that
                  shifts when the buttons arrive (PR #55 review a).
                  푸터는 done 시점에 한 번만 — 시각과 피드백 버튼을 함께 —
                  마운트된다. 스트리밍 중 "방금"만 먼저 떴다가 버튼이 오며
                  밀리는 이중 리플로우를 없앤다 (PR #55 리뷰 a).
                  Time comes first and the row is locked to the button height
                  (min-h-6 = icon-xs size-6): at done the id is still turn-local,
                  so the buttons only append to the right after refreshMessages
                  swaps in the real id — no x or y shift (webapp-spec S29).
                  시각을 먼저 두고 줄 높이를 버튼 높이로 고정한다(min-h-6 =
                  icon-xs size-6): done 시점엔 id가 아직 턴 로컬이라 버튼은
                  refreshMessages가 실제 id로 바꾼 뒤 오른쪽에 덧붙기만 한다 —
                  가로·세로 밀림 없음 (webapp-spec S29). */}
              {message.status === "done" && (showFeedback || message.createdAt || message.paidUntil) && (
                <div className="flex min-h-6 items-center gap-2">
                  <MessageTime createdAt={message.createdAt} />
                  <PaidBadge paidUntil={message.paidUntil} />
                  {showFeedback && onFeedback && (
                    <FeedbackButtons
                      rating={message.myFeedback}
                      onPick={(rating) => {
                        const opening = rating === -1 && message.myFeedback !== -1;
                        if (onFeedbackReason) setReasonFor(opening ? message.id : null);
                        onFeedback(message.id, rating);
                      }}
                    />
                  )}
                </div>
              )}
              {reasonFor === message.id && onFeedbackReason && (
                <FeedbackReasonBox
                  onSend={(comment) => onFeedbackReason(message.id, comment)}
                  onClose={() => setReasonFor(null)}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
