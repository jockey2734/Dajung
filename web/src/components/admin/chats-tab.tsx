"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, FileText, Paperclip, Search, ThumbsDown, ThumbsUp } from "lucide-react";
import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { EmptyState } from "@/components/shell/empty-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { displayName } from "@/lib/display-name";
import { parseReason } from "@/lib/feedback-reason";
import { toCitations } from "@/lib/feedback-view";
import { formatRelativeTime } from "@/lib/relative-time";
import { ROLE_LABELS } from "@/lib/roles";
import { ROUTE_LABELS } from "@/lib/route-labels";
import { cn } from "@/lib/utils";
import { type ChatModelFilter, useAdminChat, useAdminChats } from "@/lib/use-admin-chats";
import type { AdminUserOut } from "@/types/admin";
import type { ChatMessageOut, ChatSummaryOut } from "@/types/admin-chats";

const SEARCH_DELAY_MS = 300;

// Owner-only, read-only view of everyone's chats (2026-12-10). The privacy notice
// says only the operator reads other people's chats, to check errors and improve.
// 운영자 전용, 읽기 전용 대화 보기 (2026-12-10). 개인정보 안내대로 다른 사람의 대화는
// 운영자만 오류 확인·개선 목적으로 본다.
export function ChatsTab({ users }: { users: AdminUserOut[] }) {
  const [userId, setUserId] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [model, setModel] = useState<ChatModelFilter>("");
  const [openId, setOpenId] = useState<string | null>(null);
  // The search runs on the server, so wait for a pause in typing.
  // 검색은 서버에서 하니 입력이 잠깐 멈출 때까지 기다린다.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const { items, total, loading, error, hasMore, loadMore } = useAdminChats({
    userId,
    includeDeleted,
    query,
    model,
  });
  const filtered = query !== "" || model !== "";

  if (openId) return <ChatView chatId={openId} onBack={() => setOpenId(null)} />;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm text-taupe">
        다른 사람의 대화이므로 운영자만 볼 수 있습니다. 오류 확인과 자료 개선에만 쓰세요.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="relative block sm:w-64">
          <span className="sr-only">대화 검색</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-taupe"
          />
          <input
            type="search"
            value={text}
            maxLength={100}
            onChange={(event) => setText(event.target.value)}
            placeholder="대화 제목 또는 내용 검색..."
            className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-8 text-sm text-ink placeholder:text-taupe focus-visible:border-primary focus-visible:outline-none"
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="chats-user">사람</Label>
          <select
            id="chats-user"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">모든 사람</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {displayName(user, "admin")} · {ROLE_LABELS[user.role]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="chats-model">답한 모델</Label>
          <select
            id="chats-model"
            value={model}
            onChange={(e) => setModel(e.target.value as ChatModelFilter)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">전체 모델</option>
            <option value="local">로컬 모델</option>
            <option value="paid">유료 대체 (Claude)</option>
          </select>
        </div>
        <label className="flex h-9 items-center gap-2 text-body-sm text-mocha">
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(e) => setIncludeDeleted(e.target.checked)}
          />
          본인이 지운 대화도 보기
        </label>
        <span aria-live="polite" className="text-caption text-taupe sm:ml-auto sm:self-center">
          {total}개 대화
        </span>
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {error}
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-md border border-card-border bg-canvas">
          {filtered ? (
            <EmptyState title="맞는 대화가 없습니다" hint="검색어나 모델을 바꿔 보세요." />
          ) : (
            <EmptyState title="대화가 없습니다" hint="질문이 오가면 여기에 모입니다." />
          )}
        </div>
      )}
      <ul className="flex flex-col divide-y overflow-hidden divide-hairline rounded-md border border-card-border bg-canvas">
        {items.map((chat) => (
          <ChatRow key={chat.id} chat={chat} onOpen={() => setOpenId(chat.id)} />
        ))}
      </ul>
      {hasMore && (
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => void loadMore()}>
          {loading ? "불러오는 중…" : "더 보기"}
        </Button>
      )}
    </div>
  );
}

function ChatRow({ chat, onOpen }: { chat: ChatSummaryOut; onOpen: () => void }) {
  const who = displayName(chat.user, "admin");
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface sm:px-4"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-2 font-medium text-ink">
            <span className="truncate">{chat.title || "(제목 없음)"}</span>
            {chat.status === "deleted" && (
              <span className="shrink-0 rounded-full border border-hairline bg-canvas px-2 text-caption text-taupe">
                삭제됨
              </span>
            )}
          </span>
          <span className="text-caption text-taupe">
            {who} · {ROLE_LABELS[chat.user.role] ?? chat.user.role} · 메시지 {chat.message_count}개 ·{" "}
            {formatRelativeTime(chat.last_message_at ?? chat.created_at)}
          </span>
        </span>
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-taupe transition-transform group-hover:translate-x-0.5"
        />
      </button>
    </li>
  );
}

function ChatView({ chatId, onBack }: { chatId: string; onBack: () => void }) {
  const { chat, error } = useAdminChat(chatId);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-4" />
          목록
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {error}
        </p>
      )}
      {!chat && !error && <p className="p-4 text-center text-taupe">불러오는 중…</p>}
      {chat && (
        <>
          <div className="flex flex-col gap-0.5">
            <h3 className="font-semibold text-ink">{chat.chat.title || "(제목 없음)"}</h3>
            <p className="text-caption text-taupe">
              {displayName(chat.chat.user, "admin")} ·{" "}
              {ROLE_LABELS[chat.chat.user.role] ?? chat.chat.user.role}
              {chat.chat.status === "deleted" && " · 본인이 지운 대화"}
            </p>
          </div>
          <ol className="flex flex-col gap-2">
            {chat.messages.map((message) => (
              <MessageItem key={message.id} message={message} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

// The file-list answer is written without a model and stores "none".
// 자료 목록 답은 모델 없이 쓰여 "none"이 저장된다.
function shownModel(model: string | null): string | null {
  return model && model !== "none" ? model : null;
}

function MessageItem({ message }: { message: ChatMessageOut }) {
  const question = message.role === "user";
  const model = shownModel(message.model);
  const { picks, note } = parseReason(message.rating_comment);
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-md border p-3 sm:p-4",
        question ? "border-hairline bg-surface" : "border-card-border bg-canvas",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-taupe">
        <span className="font-medium text-mocha">{question ? "질문" : "답"}</span>
        <span>{formatRelativeTime(message.created_at)}</span>
        {message.route && <span>· {ROUTE_LABELS[message.route] ?? message.route}</span>}
        {model && (
          <code className="rounded-full border border-hairline bg-surface px-2 font-mono text-[11px] text-mocha">
            {model}
          </code>
        )}
        {message.backend === "anthropic" && (
          <span className="rounded-full bg-primary-soft px-2 text-caption-bold text-primary">유료</span>
        )}
        {message.status !== "completed" && (
          <span className="text-semantic-error">· {message.status}</span>
        )}
        {message.rating === -1 && <ThumbsDown aria-label="싫어요" className="size-4 text-semantic-error" />}
        {message.rating === 1 && <ThumbsUp aria-label="좋아요" className="size-4 text-primary" />}
      </div>
      {message.attachments.length > 0 && (
        <p className="flex items-center gap-1 text-caption text-taupe">
          <Paperclip className="size-3" aria-hidden />
          {message.attachments.join(" · ")}
        </p>
      )}
      {question ? (
        <p className="whitespace-pre-wrap text-body-sm text-ink">{message.content}</p>
      ) : (
        // Same renderer as the chat, so headings, lists and [n] badges look the same.
        // 채팅과 같은 렌더러라 제목·목록·[n] 배지가 똑같이 보인다.
        <div className="markdown-content text-body-sm text-ink">
          <AnswerMarkdown content={message.content} citations={toCitations(message.citations)} />
        </div>
      )}
      {(picks.length > 0 || note) && (
        <p className="rounded-sm bg-semantic-error-soft px-2 py-1 text-body-sm text-ink">
          싫어요 이유: {[...picks, note].filter(Boolean).join(" · ")}
        </p>
      )}
      {message.sources.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-hairline-soft pt-2">
          <span className="text-caption text-taupe">근거 자료</span>
          <ul aria-label="근거 자료" className="flex flex-wrap gap-1.5">
            {message.sources.map((name) => (
              <li
                key={name}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-caption text-mocha"
              >
                <FileText aria-hidden className="size-3 shrink-0 text-taupe" />
                <span className="truncate">{name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}
