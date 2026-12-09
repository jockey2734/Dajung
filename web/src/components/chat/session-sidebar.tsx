"use client";

import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, PanelLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/relative-time";
import { EmptyState } from "@/components/shell/empty-state";
import { groupSessionsByShelf } from "@/lib/session-shelves";
import type { SessionSummary } from "@/lib/chat-types";

// webapp-spec S4: exact key so a saved preference survives across sessions.
const SIDEBAR_STORAGE_KEY = "dajung.sidebar";
// Matches the API's session title limit (SESSION_TITLE_MAX).
// API 세션 제목 한도(SESSION_TITLE_MAX)와 같다.
const SESSION_TITLE_MAX = 100;

export function SessionSidebar({
  sessions,
  activeSessionId,
  onSelect,
  onNewChat,
  onDelete,
  onRename,
}: {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
}) {
  // Defaults to expanded on the server render; the effect below reconciles
  // with localStorage right after mount (avoids an SSR/client markup
  // mismatch since localStorage doesn't exist on the server).
  // 서버 렌더는 펼침 기본값으로 시작하고, 마운트 직후 effect가 localStorage와
  // 맞춘다(localStorage가 서버엔 없어 SSR/클라이언트 마크업 불일치 방지).
  const [collapsed, setCollapsed] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // Enter or Escape closes the field, and its blur must not act a second time.
  // Enter나 Escape로 칸을 닫은 뒤 blur가 한 번 더 처리하지 않게 한다.
  const renameDoneRef = useRef(false);
  // The menu item only marks the row; the field opens once the menu has closed, so the
  // closing menu does not pull focus away and blur the field.
  // 메뉴 항목은 행만 표시하고, 칸은 메뉴가 닫힌 뒤 연다 — 닫히는 메뉴가 포커스를 가져가
  // 칸이 blur되지 않게.
  const pendingRenameRef = useRef<SessionSummary | null>(null);

  function startRename(session: SessionSummary) {
    renameDoneRef.current = false;
    setDraft(session.title);
    setRenamingId(session.id);
  }

  // A blank or unchanged name changes nothing.
  // 비었거나 그대로인 이름은 아무것도 바꾸지 않는다.
  function finishRename(session: SessionSummary, save: boolean) {
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    const title = draft.trim();
    if (save && title && title !== session.title) onRename(session.id, title);
    setRenamingId(null);
  }

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "collapsed");
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "collapsed" : "expanded");
      return next;
    });
  }

  if (collapsed) {
    return (
      <div className="flex w-12 flex-col items-center gap-2 border-r border-hairline bg-surface py-3">
        <Button variant="ghost" size="icon" aria-label="세션 사이드바 펼치기" onClick={toggleCollapsed}>
          <PanelLeft className="size-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-[clamp(280px,25%,400px)] flex-col border-r border-hairline bg-surface">
      <div className="flex items-center gap-2 p-3">
        <Button className="flex-1 justify-start gap-2" onClick={onNewChat}>
          <Plus className="size-4" />새 채팅
        </Button>
        <Button variant="ghost" size="icon" aria-label="세션 사이드바 접기" onClick={toggleCollapsed}>
          <PanelLeft className="size-4" />
        </Button>
      </div>
      {/* A bookshelf: chats sit on dated shelves (session-shelves.ts). Each shelf
          name rests on a stronger "plank" line and each chat is a book
          separated by a hairline; the open chat is pulled out a shade darker.
          책장: 대화는 날짜 선반에 놓인다 (session-shelves.ts). 선반 이름은 진한
          "선반" 선 위에, 대화마다 얇은 선으로 나뉜 책 한 권, 열린 대화는 한 단계
          진하게 꺼내 둔다. */}
      <div className="flex-1 overflow-y-auto pb-3">
        {sessions.length === 0 && (
          <EmptyState size="sm" title="아직 대화가 없습니다" hint="첫 질문을 하면 여기 책장에 꽂힙니다." />
        )}
        {groupSessionsByShelf(sessions).map((shelf) => (
          <section key={shelf.label} aria-label={shelf.label}>
            <h2 className="border-b border-hairline-strong px-3.5 pt-4 pb-1.5 text-caption-bold text-mocha">
              {shelf.label}
            </h2>
            {shelf.sessions.map((session) => (
              <div
                key={session.id}
                className={cn(
                  "group flex items-center gap-1 border-b border-hairline px-3.5 py-2.5 text-body-sm text-ink",
                  session.id === activeSessionId
                    ? "bg-shelf-active font-semibold"
                    : "hover:bg-hairline-soft",
                )}
              >
                {session.id === renamingId ? (
                  <input
                    aria-label="대화 이름"
                    value={draft}
                    maxLength={SESSION_TITLE_MAX}
                    autoFocus
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        finishRename(session, true);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        finishRename(session, false);
                      }
                    }}
                    onBlur={() => finishRename(session, true)}
                    className="min-w-0 flex-1 rounded-sm border border-input bg-canvas px-1.5 py-1 text-body-sm text-ink outline-none focus:ring-1 focus:ring-ring"
                  />
                ) : (
                  <button
                    type="button"
                    aria-current={session.id === activeSessionId ? "true" : undefined}
                    onClick={() => onSelect(session.id)}
                    className="flex min-w-0 flex-1 flex-col items-start text-left"
                  >
                    <span className="w-full truncate">{session.title}</span>
                    {session.answering ? (
                      <span className="flex items-center gap-1 text-micro font-normal text-primary">
                        <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-primary" />
                        답변 중
                      </span>
                    ) : (
                      session.lastMessageAt && (
                        <span className="text-micro font-normal text-taupe">{formatRelativeTime(session.lastMessageAt)}</span>
                      )
                    )}
                  </button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${session.title} 메뉴`}
                      className="opacity-0 group-hover:opacity-100"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  {/* After 이름 바꾸기, focus goes to the name field instead of the menu button. */}
                  {/* 이름 바꾸기 뒤에는 포커스가 메뉴 버튼 대신 이름 칸으로 간다. */}
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(event) => {
                      const pending = pendingRenameRef.current;
                      if (!pending) return;
                      event.preventDefault();
                      pendingRenameRef.current = null;
                      startRename(pending);
                    }}
                  >
                    <DropdownMenuItem
                      onSelect={() => {
                        pendingRenameRef.current = session;
                      }}
                    >
                      <Pencil />
                      이름 바꾸기
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => onDelete(session.id)}>
                      <Trash2 />
                      삭제
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
