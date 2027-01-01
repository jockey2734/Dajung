"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Globe, ThumbsDown, ThumbsUp } from "lucide-react";
import { FeedbackReasonBox } from "@/components/chat/feedback-reason-box";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RagProgress } from "@/components/chat/rag-progress";
import { RoutePill } from "@/components/chat/route-pill";
import { AnswerFiles } from "@/components/chat/answer-files";
import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { CreatedFileCard } from "@/components/chat/created-file-card";
import { PaidBadge } from "@/components/chat/paid-badge";
import { SourceChips } from "@/components/chat/source-chips";
import { formatRelativeTime } from "@/lib/relative-time";
import { cn } from "@/lib/utils";
import {
  isPersistedMessageId,
  isPickableMessage,
  type ChatMessage,
  type FallbackMode,
  type MessagePickControls,
  type RagStage,
  type WebCitation,
} from "@/lib/chat-types";
import type { SharedFile } from "@/types/files";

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

// The answer as plain text for the clipboard: the [n] markers (and the space before
// them) are dropped, since the source chips don't come along (운하 2026-12-15).
// 클립보드용 답 글: [n] 마커와 그 앞 공백은 뺀다. 출처 칩은 같이 복사되지 않으니까
// (운하 2026-12-15).
export function copyableAnswer(content: string): string {
  return content
    .replace(/[ \t]*(?:\[\d+\][ \t]*)+(?=[.,!?;:)。、])/g, "")
    .replace(/[ \t]*\[\d+\]/g, "")
    .trim();
}

// Copy next to 👍 👎: the icon turns into a check with "복사됨" for 1.5s; a failed
// copy says so instead of pretending.
// 👍 👎 옆 복사: 1.5초 동안 아이콘이 체크로 바뀌고 "복사됨"이 뜬다. 복사에 실패하면
// 된 척하지 않고 그렇게 말한다.
function CopyButton({ content }: { content: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyableAnswer(content));
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1500);
  };
  return (
    <span className="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="답 복사"
        title="답 복사"
        className={cn("opacity-60 hover:opacity-100", state === "copied" && "text-primary opacity-100")}
        onClick={() => void copy()}
      >
        {state === "copied" ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      </Button>
      <span aria-live="polite" className="text-micro text-muted-foreground">
        {state === "copied" ? "복사됨" : state === "failed" ? "복사하지 못했습니다" : ""}
      </span>
    </span>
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

function FollowUpChips({
  questions,
  onPick,
}: {
  questions: string[];
  onPick: (question: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1">
      <span className="text-micro text-taupe">이어서 물어보기</span>
      {questions.map((question) => (
        <button
          key={question}
          type="button"
          onClick={() => onPick(question)}
          className="inline-flex min-h-8 max-w-full items-center rounded-full border border-hairline bg-canvas px-3 py-1 text-left text-body-sm text-mocha transition-colors hover:border-hairline-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {question}
        </button>
      ))}
    </div>
  );
}

// What a screen reader hears for a message's checkbox: whose message it is and how it
// starts (the message itself is inert while picking).
// 메시지 체크 칸을 화면 낭독기가 읽는 말: 누구의 메시지인지와 첫 부분 (고르는 동안 메시지
// 본문은 inert라서).
const PICK_PREVIEW_CHARS = 40;

export function pickLabel(message: ChatMessage): string {
  const who = message.role === "user" ? "내 질문" : "다정 AI 답";
  const text = message.content.replace(/\s+/g, " ").trim();
  const preview = text.length > PICK_PREVIEW_CHARS ? `${text.slice(0, PICK_PREVIEW_CHARS)}…` : text;
  return `${who}: ${preview}`;
}

// One message while picking for an export (운하 2027-01-01): a checkbox on the left and
// the whole row as its label, so a press anywhere on the message picks it. The message
// is inert, so its links, source chips and buttons do not react. A message that cannot
// be exported (still being written, failed) keeps an empty slot and is dimmed.
// 내보낼 메시지를 고르는 동안의 메시지 한 줄 (운하 2027-01-01): 왼쪽에 체크 칸, 줄 전체가
// 그 라벨이라 메시지 어디를 눌러도 골라진다. 메시지는 inert라 링크·출처 칩·버튼이 반응하지
// 않는다. 내보낼 수 없는 메시지(작성 중·실패)는 빈 자리를 두고 흐리게 보인다.
function PickRow({
  message,
  pick,
  children,
}: {
  message: ChatMessage;
  pick: MessagePickControls;
  children: React.ReactNode;
}) {
  if (!isPickableMessage(message)) {
    return (
      <div inert className="flex items-start gap-3 px-2 py-2 opacity-50">
        <span aria-hidden className="size-4 shrink-0" />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    );
  }
  const checked = pick.picked.has(message.id);
  return (
    <label
      data-picked={checked ? "" : undefined}
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border px-2 py-2 transition-colors",
        checked ? "border-hairline-strong bg-surface" : "border-transparent hover:bg-surface",
      )}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={() => pick.onToggle(message.id)}
        aria-label={pickLabel(message)}
        className="mt-1 bg-canvas"
      />
      <div inert className="pointer-events-none min-w-0 flex-1 select-none">
        {children}
      </div>
    </label>
  );
}

export function MessageList({
  messages,
  ragLabel,
  ragStage = null,
  onRetry,
  onFeedback,
  onFeedbackReason,
  onCitationFeedback,
  onFollowUp,
  onAcceptOffer,
  offerLocked = false,
  pick,
  sharedFiles = [],
}: {
  messages: ChatMessage[];
  ragLabel?: string | null;
  ragStage?: RagStage | null;
  onRetry?: (messageId: string) => void;
  onFeedback?: (messageId: string, rating: -1 | 1) => void;
  // Saves the optional reason after a 👎; resolves to whether it was saved.
  // 👎 뒤 선택 이유를 저장하고, 저장됐는지 돌려준다.
  onFeedbackReason?: (messageId: string, comment: string) => Promise<boolean>;
  // Toggles one document citation's “안 맞아요” mark on my answer.
  // 내 답의 문서 인용 하나의 “안 맞아요” 표시를 켜고 끈다.
  onCitationFeedback?: (messageId: string, marker: number) => void;
  // Clicking a follow-up chip fills the composer (never sends by itself).
  // 후속 질문 칩을 누르면 입력창만 채운다 (스스로 보내지 않는다).
  onFollowUp?: (question: string) => void;
  onAcceptOffer?: (messageId: string, mode: FallbackMode) => void;
  offerLocked?: boolean;
  // Set while messages are being picked for an export: every message gets a checkbox
  // and the per-answer actions (copy, 👍/👎, follow-ups, offers) step aside.
  // 내보낼 메시지를 고르는 동안에만 준다. 메시지마다 체크 칸이 붙고, 답마다 있던 동작
  // (복사, 👍/👎, 후속 질문, 제안)은 비켜 준다.
  pick?: MessagePickControls;
  // Files 집행부 may download now; answers name them by id.
  // 집행부가 지금 받을 수 있는 파일. 답은 id로 가리킨다.
  sharedFiles?: SharedFile[];
}) {
  // The answer whose "why 👎" box is open; a new 👎 opens it, undoing 👎 closes it.
  // "왜 👎" 상자가 열린 답. 새 👎가 열고, 👎를 취소하면 닫힌다.
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const picking = pick !== undefined;
  // While picking, each message sits in a PickRow; otherwise the row is untouched.
  // 고르는 동안에는 메시지를 PickRow에 넣고, 아니면 줄을 그대로 둔다.
  const row = (message: ChatMessage, body: React.ReactElement) =>
    pick ? (
      <PickRow key={message.id} message={message} pick={pick}>
        {body}
      </PickRow>
    ) : (
      body
    );
  return (
    <div className={cn("flex flex-col", picking ? "gap-1" : "gap-4")}>
      {messages.map((message) => {
        if (message.role === "user") {
          return row(
            message,
            <div key={message.id} className="flex flex-col items-end gap-1">
              <div className="max-w-[85%] rounded-lg bg-primary-soft sm:max-w-[75%] px-4 py-2.5 text-body text-ink">
                {message.content}
              </div>
              <MessageTime createdAt={message.createdAt} />
            </div>,
          );
        }

        if (message.status === "error") {
          return row(
            message,
            <div key={message.id} className="flex justify-start">
              <div className="max-w-[85%] sm:max-w-[75%]">
                <ErrorCard
                  message={message.errorMessage ?? "응답 생성 중 오류가 발생했습니다."}
                  onRetry={onRetry ? () => onRetry(message.id) : undefined}
                />
              </div>
            </div>,
          );
        }

        if (message.status === "streaming" && message.content === "") {
          return row(
            message,
            <div key={message.id} className="flex justify-start">
              <RagProgress
                label={ragLabel ?? "질문을 분류하고 있어요"}
                stage={ragStage}
                startedAt={message.createdAt}
              />
            </div>,
          );
        }

        const webCitations = (message.citations ?? []).filter(
          (citation): citation is WebCitation => citation.kind === "web",
        );
        const showFeedback =
          !picking && Boolean(onFeedback) && message.status === "done" && isPersistedMessageId(message.id);
        const citationFeedback =
          onCitationFeedback && message.status === "done" && isPersistedMessageId(message.id)
            ? {
                marked: message.citationFeedbackMarkers ?? [],
                onToggle: (marker: number) => onCitationFeedback(message.id, marker),
              }
            : undefined;

        return row(
          message,
          <div key={message.id} className="flex justify-start">
            {/* No box: the answer sits on the page like a document (운하 2026-12-15),
                its text capped at 48rem so lines stay readable in the 1024px column.
                상자 없이 문서처럼 페이지 위에 (운하 2026-12-15). 1024px 기둥에서도 줄이
                읽기 좋게 글 폭은 48rem까지. */}
            <div data-answer="" className="flex w-full max-w-3xl flex-col gap-2.5 text-body text-espresso">
              {message.route && <RoutePill route={message.route} />}
              <div className="markdown-content">
                <AnswerMarkdown
                  content={message.content}
                  citations={message.citations ?? []}
                  citationFeedback={citationFeedback}
                />
              </div>
              {message.createdFile && <CreatedFileCard file={message.createdFile} />}
              {message.status === "done" && (
                <SourceChips citations={message.citations ?? []} citationFeedback={citationFeedback} />
              )}
              {!picking && message.status === "done" && (
                <AnswerFiles ids={message.sharedFileIds ?? []} files={sharedFiles} />
              )}
              {webCitations.length > 0 && <WebSourceList citations={webCitations} />}
              {!picking &&
                message.status === "done" &&
                onFollowUp &&
                message.followUps &&
                message.followUps.length > 0 && (
                  <FollowUpChips questions={message.followUps} onPick={onFollowUp} />
                )}
              {!picking && onAcceptOffer && message.status === "done" && message.offer === "web_search" && (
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
              {message.status === "done" && (showFeedback || message.createdAt || message.paidUntil || message.content) && (
                <div className="flex min-h-6 items-center gap-2">
                  <MessageTime createdAt={message.createdAt} />
                  <PaidBadge paidUntil={message.paidUntil} />
                  {!picking && message.content && <CopyButton content={message.content} />}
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
              {!picking && reasonFor === message.id && onFeedbackReason && (
                <FeedbackReasonBox
                  onSend={(comment) => onFeedbackReason(message.id, comment)}
                  onClose={() => setReasonFor(null)}
                />
              )}
            </div>
          </div>,
        );
      })}
    </div>
  );
}
