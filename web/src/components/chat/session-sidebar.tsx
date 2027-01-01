"use client";

import { useEffect, useRef, useState } from "react";
import { Download, MoreHorizontal, PanelLeft, Pencil, Plus, Search, Trash2, X } from "lucide-react";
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
  onExport,
  mobileOpen = false,
  onMobileClose,
}: {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  // Opens the 내보내기 pop-up for this conversation (운하 2027-01-01).
  // 이 대화의 내보내기 팝업을 연다 (운하 2027-01-01).
  onExport: (session: SessionSummary) => void;
  // Phones (below sm) show the list as a drawer over the chat, opened from the chat's
  // ≡ button (2026-12-09 mobile layout). Wide screens ignore these.
  // 휴대폰(sm 미만)은 목록을 대화 위 서랍으로 보여 주고, 대화의 ≡ 버튼으로 연다
  // (2026-12-09 모바일 배치). 넓은 화면은 무시한다.
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}) {
  // Defaults to expanded on the server render; the effect below reconciles
  // with localStorage right after mount (avoids an SSR/client markup
  // mismatch since localStorage doesn't exist on the server).
  // 서버 렌더는 펼침 기본값으로 시작하고, 마운트 직후 effect가 localStorage와
  // 맞춘다(localStorage가 서버엔 없어 SSR/클라이언트 마크업 불일치 방지).
  const [collapsed, setCollapsed] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // Title filter (운하 2026-12-13: titles only, instant on the client).
  // 제목 거르기 (운하 2026-12-13: 제목만, 클라이언트에서 바로).
  const [query, setQuery] = useState("");
  const shown = filterSessionsByTitle(sessions, query);
  // Enter or Escape closes the field, and its blur must not act a second time.
  // Enter나 Escape로 칸을 닫은 뒤 blur가 한 번 더 처리하지 않게 한다.
  const renameDoneRef = useRef(false);
  // The menu item only marks the row; the field opens once the menu has closed, so the
  // closing menu does not pull focus away and blur the field.
  // 메뉴 항목은 행만 표시하고, 칸은 메뉴가 닫힌 뒤 연다 — 닫히는 메뉴가 포커스를 가져가
  // 칸이 blur되지 않게.
  const pendingRenameRef = useRef<SessionSummary | null>(null);
  // Same for 내보내기: the pop-up opens once the menu has closed and focus is back on
  // the ⋯ button, so closing the pop-up returns focus there.
  // 내보내기도 같다. 메뉴가 닫히고 포커스가 ⋯ 버튼으로 돌아온 뒤 팝업을 열어, 팝업을 닫으면
  // 포커스가 그 버튼으로 돌아온다.
  const pendingExportRef = useRef<SessionSummary | null>(null);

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

  // Escape closes the phone drawer, like any sheet.
  // Escape로 휴대폰 서랍을 닫는다.
  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onMobileClose?.();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onMobileClose]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "collapsed" : "expanded");
      return next;
    });
  }

  // The collapsed rail is a wide-screen choice; the phone drawer always opens full.
  // 접힌 막대는 넓은 화면 전용. 휴대폰 서랍은 늘 다 펼쳐 연다.
  const rail = collapsed && (
    <div className="hidden w-12 flex-col items-center gap-2 border-r border-hairline bg-surface py-3 sm:flex">
      <Button variant="ghost" size="icon" aria-label="세션 사이드바 펼치기" onClick={toggleCollapsed}>
        <PanelLeft className="size-4" />
      </Button>
    </div>
  );

  return (
    <>
      {rail}
      {mobileOpen && (
        <div aria-hidden className="fixed inset-0 z-[45] bg-ink/40 sm:hidden" onClick={onMobileClose} />
      )}
    <div
      aria-label="대화 목록"
      className={cn(
        "flex flex-col border-r border-hairline bg-surface",
        // Phone: a drawer from the left over everything (above the bottom tab bar).
        // 휴대폰: 왼쪽에서 나오는 서랍, 모든 것 위(아래 탭 바보다 위).
        "fixed inset-y-0 left-0 z-50 w-[85vw] max-w-80 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-transform duration-200",
        mobileOpen ? "translate-x-0" : "-translate-x-full max-sm:invisible",
        // Wide screens: the usual column beside the chat.
        // 넓은 화면: 대화 옆 기존 칸.
        "sm:static sm:z-auto sm:w-[clamp(280px,25%,400px)] sm:max-w-none sm:translate-x-0 sm:p-0 sm:transition-none",
        collapsed && "sm:hidden",
      )}
    >
      <div className="flex items-center gap-2 p-3">
        {/* Phones: a "대화" heading with a light 새 채팅 button; wide screens keep the
            full-width dark button.
            휴대폰: "대화" 제목과 옅은 새 채팅 버튼. 넓은 화면은 꽉 찬 진한 버튼 그대로. */}
        <span className="flex-1 pl-1 text-body-lg font-semibold text-ink sm:hidden">대화</span>
        <Button
          className="justify-start gap-2 max-sm:h-8 max-sm:border max-sm:border-hairline-strong max-sm:bg-transparent max-sm:px-3 max-sm:text-ink sm:flex-1"
          onClick={onNewChat}
        >
          <Plus className="size-4" />새 채팅
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="세션 사이드바 접기"
          className="hidden sm:inline-flex"
          onClick={toggleCollapsed}
        >
          <PanelLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="대화 목록 닫기"
          className="sm:hidden"
          onClick={onMobileClose}
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="px-3 pb-2">
        <label className="relative block">
          <span className="sr-only">대화 검색</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-taupe"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="대화 검색..."
            className="h-8 w-full rounded-md border border-hairline bg-canvas pr-8 pl-8 text-base text-ink placeholder:text-taupe focus-visible:border-primary focus-visible:outline-none sm:text-body-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="대화 검색 지우기"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-taupe hover:bg-hairline-soft hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
      </div>
      {/* A bookshelf: chats sit on dated shelves (session-shelves.ts). Each shelf
          name rests on a stronger "plank" line and each chat is a book
          separated by a hairline; the open chat is pulled out a shade darker.
          책장: 대화는 날짜 선반에 놓인다 (session-shelves.ts). 선반 이름은 진한
          "선반" 선 위에, 대화마다 얇은 선으로 나뉜 책 한 권, 열린 대화는 한 단계
          진하게 꺼내 둔다. */}
      <div className="scrollbar-quiet flex-1 overflow-y-auto pb-3">
        {sessions.length === 0 && (
          <EmptyState size="sm" title="아직 대화가 없습니다" hint="첫 질문을 하면 여기 책장에 꽂힙니다." />
        )}
        {sessions.length > 0 && shown.length === 0 && (
          <p className="px-4 pt-6 text-center text-body-sm text-taupe">맞는 대화가 없습니다.</p>
        )}
        {groupSessionsByShelf(shown).map((shelf) => (
          <section key={shelf.label} aria-label={shelf.label}>
            {/* Phones drop the shelf and book lines: in a narrow drawer they read as a
                spreadsheet. Wide screens keep the bookshelf.
                휴대폰은 선반·책 선을 뺀다 — 좁은 서랍에선 표처럼 보인다. 넓은 화면은 책장 그대로. */}
            <h2 className="px-4 pt-4 pb-1 text-caption-bold text-taupe sm:border-b sm:border-hairline-strong sm:px-3.5 sm:pb-1.5 sm:text-mocha">
              {shelf.label}
            </h2>
            {shelf.sessions.map((session) => (
              <div
                key={session.id}
                className={cn(
                  "group mx-2 flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-body text-ink",
                  // Wide screens: an inset rounded highlight (운하 2026-12-15) over the thin
                  // book line, drawn as an inset ::after so the rounded box doesn't bend it.
                  // 넓은 화면: 안쪽으로 들어간 둥근 강조 (운하 2026-12-15). 책 선은 ::after로
                  // 안쪽에 그려서 둥근 상자에 휘지 않는다.
                  "sm:relative sm:min-h-0 sm:rounded-lg sm:px-2.5 sm:py-2.5 sm:text-body-sm",
                  "sm:after:pointer-events-none sm:after:absolute sm:after:inset-x-1 sm:after:-bottom-px sm:after:h-px sm:after:bg-hairline",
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
                        // Phones hide the time: the shelf name already dates the chat.
                        // 휴대폰은 시간을 숨긴다 — 선반 이름이 이미 날짜를 알려 준다.
                        <span className="hidden text-micro font-normal text-taupe sm:inline">
                          {formatRelativeTime(session.lastMessageAt)}
                        </span>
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
                      // Touch has no hover, so phones always show the menu.
                      // 터치에는 hover가 없어 휴대폰은 메뉴를 늘 보여 준다.
                      className="max-sm:text-taupe sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  {/* After 이름 바꾸기, focus goes to the name field instead of the menu button. */}
                  {/* 이름 바꾸기 뒤에는 포커스가 메뉴 버튼 대신 이름 칸으로 간다. */}
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(event) => {
                      const exporting = pendingExportRef.current;
                      if (exporting) {
                        pendingExportRef.current = null;
                        onExport(exporting);
                        return;
                      }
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
                    <DropdownMenuItem
                      onSelect={() => {
                        pendingExportRef.current = session;
                      }}
                    >
                      <Download />
                      내보내기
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
    </>
  );
}

// Chats whose title contains the query; spaces and case do not matter.
// 제목에 검색어가 든 대화. 띄어쓰기·대소문자는 상관없다.
export function filterSessionsByTitle(sessions: SessionSummary[], query: string): SessionSummary[] {
  const squash = (text: string) => text.toLowerCase().replace(/\s+/g, "");
  const q = squash(query);
  if (!q) return sessions;
  return sessions.filter((session) => squash(session.title).includes(q));
}
