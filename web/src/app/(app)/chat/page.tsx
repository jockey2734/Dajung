"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu, SquarePen } from "lucide-react";
import { SessionSidebar } from "@/components/chat/session-sidebar";
import { MessageList } from "@/components/chat/message-list";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatEmptyState, ChatExampleList } from "@/components/chat/chat-empty-state";
import { ExportDialog, type ExportScope } from "@/components/chat/export-dialog";
import { ExportPickBar } from "@/components/chat/export-pick-bar";
import { flashToast } from "@/components/shell/toast-provider";
import { FirstUseTutorial } from "@/components/tutorial/first-use-tutorial";
import { Button } from "@/components/ui/button";
import { isPickableMessage, type ChatMessage, type SessionSummary } from "@/lib/chat-types";
import { downloadPickedMessages, downloadSessions, type ExportFormat } from "@/lib/export-sessions";
import { onlyFeedbackChanged } from "@/lib/chat-scroll";
import { cn } from "@/lib/utils";
import { useRole } from "@/lib/role-context";
import { isExecutive } from "@/lib/roles";
import { SourceOriginalsProvider } from "@/lib/source-originals";
import { useChatStream } from "@/lib/use-chat-stream";
import { useSharedFiles } from "@/lib/use-shared-files";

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
  // Asked only when an answer names a shared file, and again when a new one does.
  // 답이 공유 파일을 적었을 때만 묻고, 새 답이 적으면 다시 묻는다.
  const namedFiles = messages.flatMap((message) => message.sharedFileIds ?? []).join(" ");
  const sharedFiles = useSharedFiles(role !== null && !member && namedFiles !== "", namedFiles);
  const [isDragging, setIsDragging] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [prefill, setPrefill] = useState<{ text: string } | null>(null);
  const dragDepth = useRef(0);
  const scrollAnchorRef = useRef<HTMLDivElement>(null);
  const isEmpty = messages.length === 0;

  // 내보내기 (운하 2027-01-01): the ⋯ menu opens a pop-up; "메시지 골라서" turns the chat
  // into a pick mode where the composer gives way to a bar (전체 선택 · 취소 · 저장).
  // 내보내기 (운하 2027-01-01): ⋯ 메뉴가 팝업을 열고, "메시지 골라서"를 고르면 대화창이
  // 고르기 상태가 되어 입력창 자리에 막대(전체 선택 · 취소 · 저장)가 놓인다.
  const [exportFor, setExportFor] = useState<SessionSummary | null>(null);
  const [pickTarget, setPickTarget] = useState<{ sessionId: string; format: ExportFormat } | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  // Picking belongs to one conversation: it shows only while that one is open.
  // 고르기는 대화 하나에 속한다. 그 대화가 열려 있는 동안에만 보인다.
  const picking = pickTarget !== null && pickTarget.sessionId === activeSessionId && !isEmpty ? pickTarget : null;
  const pickableIds = useMemo(() => messages.filter(isPickableMessage).map((message) => message.id), [messages]);
  // A pick whose message is gone (or can no longer be exported) does not count.
  // 없어졌거나 더는 내보낼 수 없는 메시지는 고른 것으로 세지 않는다.
  const pickedIds = useMemo(() => pickableIds.filter((id) => picked.has(id)), [pickableIds, picked]);

  const stopPicking = useCallback(() => {
    setPickTarget(null);
    setPicked(new Set());
  }, []);

  // Moving to another conversation (or a new chat) ends the picking.
  // 다른 대화(나 새 채팅)로 가면 고르기가 끝난다.
  useEffect(() => {
    setPickTarget((current) => (current !== null && current.sessionId !== activeSessionId ? null : current));
  }, [activeSessionId]);

  // Escape cancels, unless an open menu or pop-up already used the key.
  // Escape로 취소한다. 열려 있던 메뉴나 팝업이 그 키를 이미 썼으면 그대로 둔다.
  const pickingOn = picking !== null;
  useEffect(() => {
    if (!pickingOn) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) stopPicking();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickingOn, stopPicking]);

  const exportFailed = () => flashToast("내보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.");

  async function startPicking(sessionId: string, format: ExportFormat) {
    setDrawerOpen(false);
    if (sessionId !== activeSessionId) {
      const opened = await selectSession(sessionId).catch(() => false);
      if (!opened) {
        flashToast("대화를 열지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
        return;
      }
    }
    setPicked(new Set());
    setPickTarget({ sessionId, format });
  }

  function handleExport(session: SessionSummary, scope: ExportScope, format: ExportFormat) {
    setExportFor(null);
    if (scope === "pick") void startPicking(session.id, format);
    else void downloadSessions([session.id], format).catch(exportFailed);
  }

  function togglePicked(messageId: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(messageId)) next.add(messageId);
      return next;
    });
  }

  async function savePicked() {
    if (picking === null || pickedIds.length === 0 || saving) return;
    setSaving(true);
    try {
      await downloadPickedMessages(picking.sessionId, pickedIds, picking.format);
      stopPicking();
    } catch {
      exportFailed();
    } finally {
      setSaving(false);
    }
  }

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
    // No attaching while messages are being picked: the composer is hidden then.
    // 메시지를 고르는 동안에는 첨부하지 않는다. 그때는 입력창이 숨어 있다.
    if (event.dataTransfer.types.includes("Files") && !picking) setIsDragging(true);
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
    if (event.dataTransfer.files.length > 0 && !picking) void uploadFiles(event.dataTransfer.files);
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
        onExport={setExportFor}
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
            {/* A failed me lookup (role null) offers no originals, like a normal member.
                me 조회가 실패하면(role null) 일반 부원처럼 원본을 내놓지 않는다. */}
            <SourceOriginalsProvider enabled={role !== null && !member}>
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
                pick={picking ? { picked, onToggle: togglePicked } : undefined}
                sharedFiles={sharedFiles}
              />
            </SourceOriginalsProvider>
            <div ref={scrollAnchorRef} />
            </div>
          </div>
        )}
        {picking && (
          <ExportPickBar
            count={pickedIds.length}
            total={pickableIds.length}
            format={picking.format}
            saving={saving}
            onSelectAll={() => setPicked(new Set(pickableIds))}
            onClear={() => setPicked(new Set())}
            onCancel={stopPicking}
            onSave={() => void savePicked()}
          />
        )}
        {/* While picking, the composer is only hidden, never unmounted: a half-typed
            question is still there after 취소 or 저장.
            고르는 동안 입력창은 숨기기만 하고 떼지 않는다. 쓰던 질문이 취소나 저장 뒤에도
            그대로 있다. */}
        <div className={picking ? "hidden" : "contents"}>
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
        </div>
        {/* First-use tutorial (운하 brief, 2026-12-23): waits for an empty chat.
            첫 사용 튜토리얼 (운하 브리프, 2026-12-23): 빈 채팅을 기다린다. */}
        <FirstUseTutorial emptyChat={isEmpty} />
        <ExportDialog session={exportFor} onClose={() => setExportFor(null)} onConfirm={handleExport} />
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
