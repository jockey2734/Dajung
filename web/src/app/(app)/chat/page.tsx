"use client";

import { useEffect, useRef, useState } from "react";
import { Menu, SquarePen } from "lucide-react";
import { SessionSidebar } from "@/components/chat/session-sidebar";
import { MessageList } from "@/components/chat/message-list";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatEmptyState, ChatExampleList } from "@/components/chat/chat-empty-state";
import { FirstUseTutorial } from "@/components/tutorial/first-use-tutorial";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/lib/chat-types";
import { onlyFeedbackChanged } from "@/lib/chat-scroll";
import { cn } from "@/lib/utils";
import { useRole } from "@/lib/role-context";
import { isExecutive } from "@/lib/roles";
import { useChatStream } from "@/lib/use-chat-stream";

export default function ChatPage() {
  const {
    sessions,
    activeSessionId,
    messages,
    ragLabel,
    ragStage,
    attachments,
    remaining,
    isStreaming,
    selectSession,
    newChat,
    deleteSession,
    renameSession,
    uploadFiles,
    attaching,
    removeAttachment,
    sendMessage,
    retry,
    setFeedback,
    sendFeedbackReason,
    setCitationFeedback,
    acceptOffer,
  } = useChatStream();

  const role = useRole();
  // Normal members attach pictures only (ADR-034, 2026-12-10); null (me failed) keeps every type.
  // 일반 부원은 사진만 첨부한다 (ADR-034, 2026-12-10). null(me 실패)은 모든 형식을 둔다.
  const member = role !== null && !isExecutive(role);
  const [isDragging, setIsDragging] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [prefill, setPrefill] = useState<{ text: string } | null>(null);
  const dragDepth = useRef(0);
  const scrollAnchorRef = useRef<HTMLDivElement>(null);
  const isEmpty = messages.length === 0;

  // Follow new content to the bottom, but not a 👍/👎 or “안 맞아요” mark: that would
  // carry the answer (and its open source card) away from the reader.
  // 새 내용은 맨 아래로 따라가되 👍/👎·“안 맞아요” 표시에는 움직이지 않는다. 움직이면 답과
  // 열린 출처 카드가 읽던 자리에서 밀려난다.
  const scrolledFor = useRef<ChatMessage[]>([]);
  useEffect(() => {
    const marksOnly = onlyFeedbackChanged(scrolledFor.current, messages);
    scrolledFor.current = messages;
    if (!marksOnly) scrollAnchorRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  // /chat?ask=… (이용 안내 example pills, 운하 2026-12-15) fills the box once and never
  // sends: the reader presses send, so no question is spent by just looking.
  // /chat?ask=… (이용 안내 예시 알약, 운하 2026-12-15)는 입력칸을 한 번 채우기만 하고
  // 보내지 않는다. 보내기는 읽는 사람이 눌러, 보기만 해서는 질문 수가 줄지 않는다.
  useEffect(() => {
    const ask = new URLSearchParams(window.location.search).get("ask")?.trim().slice(0, 500);
    if (!ask) return;
    setPrefill({ text: ask });
    window.history.replaceState(null, "", "/chat");
  }, []);

  function handleDragEnter(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current += 1;
    if (event.dataTransfer.types.includes("Files")) setIsDragging(true);
  }

  function handleDragLeave(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDragging(false);
  }

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setIsDragging(false);
    // Members may drop pictures too; the API refuses other types with a message.
    // 일반 부원도 사진은 놓을 수 있다. 다른 형식은 API가 이유와 함께 거절한다.
    if (event.dataTransfer.files.length > 0) void uploadFiles(event.dataTransfer.files);
  }

  return (
    <div className="flex h-[calc(100dvh-var(--topbar-h,3.5rem)-var(--tabbar-h,0px))]">
      <SessionSidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelect={(id) => {
          setDrawerOpen(false);
          void selectSession(id);
        }}
        onNewChat={() => {
          setDrawerOpen(false);
          newChat();
        }}
        onDelete={(id) => void deleteSession(id)}
        onRename={(id, title) => void renameSession(id, title)}
        mobileOpen={drawerOpen}
        onMobileClose={() => setDrawerOpen(false)}
      />
      {/* Children stay in fixed slots (overlay, top, composer, bottom) so React
          keeps the composer mounted when the first message arrives: only the
          parts around it swap. Empty: top and bottom halves grow equally, which
          puts the composer in the vertical middle.
          자식 자리(오버레이·위·입력창·아래)를 고정해 첫 메시지가 와도 React가 입력창을
          그대로 둔다 — 주변만 바뀐다. 빈 채팅에선 위·아래 절반이 같이 늘어나 입력창이
          세로 가운데에 온다. */}
      <div
        className={cn("relative flex min-w-0 flex-1 flex-col", isEmpty && "overflow-y-auto bg-room")}
        onDragEnter={handleDragEnter}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Phones: the chat list is a drawer, opened here (2026-12-09 mobile layout).
            휴대폰: 대화 목록은 서랍이고 여기서 연다 (2026-12-09 모바일 배치). */}
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-hairline bg-canvas px-2 sm:hidden">
          <Button variant="ghost" size="icon" aria-label="대화 목록 열기" onClick={() => setDrawerOpen(true)}>
            <Menu className="size-5" />
          </Button>
          <span className="min-w-0 flex-1 truncate px-1 text-center text-body-sm-medium text-ink">
            {sessions.find((s) => s.id === activeSessionId)?.title ?? "새 채팅"}
          </span>
          <Button variant="ghost" size="icon" aria-label="새 채팅" onClick={newChat}>
            <SquarePen className="size-5" />
          </Button>
        </div>
        {isDragging && (
          <div className="absolute inset-2 z-10 flex items-center justify-center rounded-lg border-[1.5px] border-dashed border-primary bg-primary-soft/80 text-body-lg text-ink">
            {member ? "사진을 여기에 놓으세요" : "파일을 여기에 놓으세요"}
          </div>
        )}
        {isEmpty ? (
          <div className="flex flex-1 flex-col justify-end px-4 pt-6 pb-6 sm:px-6 sm:pt-10">
            <ChatEmptyState member={member} />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
            {/* The scroll area spans the screen (scrollbar at the edge); the reading
                column is centred, 1024px, holding both the question bubbles (right) and
                the answers (left) (운하 2026-12-13: 768px felt narrow on a 32" screen).
                스크롤 영역은 화면 끝까지(스크롤바는 가장자리), 읽는 기둥은 가운데
                1024px. 질문 말풍선(오른쪽)과 답(왼쪽)이 같은 기둥 안에 있다
                (운하 2026-12-13: 32인치 화면에서 768px는 좁았다). */}
            <div className="mx-auto w-full max-w-5xl">
            <MessageList
              messages={messages}
              ragLabel={ragLabel}
              ragStage={ragStage}
              onRetry={retry}
              onFeedback={setFeedback}
              onFeedbackReason={sendFeedbackReason}
              onCitationFeedback={setCitationFeedback}
              onFollowUp={(question) => setPrefill({ text: question })}
              onAcceptOffer={acceptOffer}
              offerLocked={isStreaming}
            />
            <div ref={scrollAnchorRef} />
            </div>
          </div>
        )}
        <ChatComposer
          attachments={attachments}
          onAttach={(files) => void uploadFiles(files)}
          onRemoveAttachment={removeAttachment}
          remaining={remaining}
          busy={isStreaming}
          onSend={sendMessage}
          prefill={prefill}
          picturesOnly={member}
          attaching={attaching}
          centered={isEmpty}
        />
        {/* First-use tutorial (운하 brief, 2026-12-23): waits for an empty chat.
            첫 사용 튜토리얼 (운하 브리프, 2026-12-23): 빈 채팅을 기다린다. */}
        <FirstUseTutorial emptyChat={isEmpty} />
        {isEmpty && (
          <div className="flex flex-1 flex-col px-4 pt-4 pb-10 sm:px-6">
            <div className="mx-auto w-full max-w-2xl">
              <ChatExampleList member={member} onPickExample={(text) => setPrefill({ text })} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
