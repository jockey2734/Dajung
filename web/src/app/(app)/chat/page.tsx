"use client";

import { useEffect, useRef, useState } from "react";
import { SessionSidebar } from "@/components/chat/session-sidebar";
import { MessageList } from "@/components/chat/message-list";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatEmptyState, ChatExampleList } from "@/components/chat/chat-empty-state";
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
    removeAttachment,
    sendMessage,
    retry,
    setFeedback,
    acceptOffer,
  } = useChatStream();

  const role = useRole();
  // Normal members cannot upload (ADR-034); null (me failed) keeps uploads on.
  // 일반 부원은 업로드할 수 없다 (ADR-034). null(me 실패)은 업로드를 그대로 둔다.
  const member = role !== null && !isExecutive(role);
  const [isDragging, setIsDragging] = useState(false);
  const [prefill, setPrefill] = useState<{ text: string } | null>(null);
  const dragDepth = useRef(0);
  const scrollAnchorRef = useRef<HTMLDivElement>(null);
  const isEmpty = messages.length === 0;

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function handleDragEnter(event: React.DragEvent) {
    event.preventDefault();
    if (member) return;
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
    if (member) return;
    if (event.dataTransfer.files.length > 0) void uploadFiles(event.dataTransfer.files);
  }

  return (
    <div className="flex h-[calc(100dvh-3.5rem-var(--tabbar-h,0px))]">
      <SessionSidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelect={(id) => void selectSession(id)}
        onNewChat={newChat}
        onDelete={(id) => void deleteSession(id)}
        onRename={(id, title) => void renameSession(id, title)}
      />
      {/* Children stay in fixed slots (overlay, top, composer, bottom) so React
          keeps the composer mounted when the first message arrives: only the
          parts around it swap. Empty: top and bottom halves grow equally, which
          puts the composer in the vertical middle.
          자식 자리(오버레이·위·입력창·아래)를 고정해 첫 메시지가 와도 React가 입력창을
          그대로 둔다 — 주변만 바뀐다. 빈 채팅에선 위·아래 절반이 같이 늘어나 입력창이
          세로 가운데에 온다. */}
      <div
        className={cn("relative flex flex-1 flex-col", isEmpty && "overflow-y-auto bg-cream")}
        onDragEnter={handleDragEnter}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragging && (
          <div className="absolute inset-2 z-10 flex items-center justify-center rounded-lg border-[1.5px] border-dashed border-primary bg-primary-soft/80 text-body-lg text-ink">
            파일을 여기에 놓으세요
          </div>
        )}
        {isEmpty ? (
          <div className="flex flex-1 flex-col justify-end px-6 pt-10 pb-6">
            <ChatEmptyState member={member} />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-6">
            <MessageList
              messages={messages}
              ragLabel={ragLabel}
              ragStage={ragStage}
              onRetry={retry}
              onFeedback={setFeedback}
              onAcceptOffer={acceptOffer}
              offerLocked={isStreaming}
            />
            <div ref={scrollAnchorRef} />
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
          canAttach={!member}
          centered={isEmpty}
        />
        {isEmpty && (
          <div className="flex flex-1 flex-col px-6 pt-4 pb-10">
            <div className="mx-auto w-full max-w-2xl">
              <ChatExampleList member={member} onPickExample={(text) => setPrefill({ text })} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
