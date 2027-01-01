"use client";

import { flashToast } from "@/components/shell/toast-provider";
import { useCallback, useEffect, useRef, useState } from "react";
import { storedSessionId, storeSessionId } from "@/lib/active-session";
import { readChatSSEStream } from "@/lib/sse-parser";
import type { AttachmentChip, ChatMessage, Citation, FallbackMode, RagStage, SessionSummary } from "@/lib/chat-types";
import { STAGE_LABELS, isPersistedMessageId, isRagStage } from "@/lib/chat-types";
import { toCreatedFile } from "@/lib/created-file";

// A turn started by an offer button does not search the club material, so it
// shows one fixed label instead of the stage labels (webapp-spec S27
// "진행표시 간소화").
// 제안 버튼으로 시작한 턴은 동아리 자료를 검색하지 않으므로, 단계 라벨 대신 고정
// 라벨 하나를 보여 준다 (webapp-spec S27 "진행표시 간소화").
const MODE_LABELS: Record<FallbackMode, string> = {
  web: "웹 검색 중...",
  plain: "답변을 생성하고 있어요",
};
// The route a button turn's answer row carries while it is written (운하
// 2027-01-02: the buttons are picked routes). A turn the router places itself
// carries "auto" until it is saved, so it never matches.
// 버튼 턴의 답변 행이 쓰이는 동안 갖는 라우트 (운하 2027-01-02: 버튼은 고른
// 라우트다). 라우터가 스스로 분류한 턴은 저장될 때까지 "auto"라서 여기에 걸리지
// 않는다.
const BUTTON_ROUTE_MODES: Record<string, FallbackMode> = { web_query: "web", chat: "plain" };

// A restored answer still being written is checked this often until it is saved.
// 작성 중인 답을 복원하면 저장될 때까지 이 간격으로 확인한다.
const POLL_MS = 3000;
// While any chat is answering, the sidebar re-reads the list this often.
// 답하는 대화가 있는 동안 사이드바가 이 간격으로 목록을 다시 읽는다.
const LIST_POLL_MS = 5000;
// The server's first title for a new chat: the question's first 30 characters.
// 새 대화의 서버 첫 제목: 질문 앞 30자.
const SESSION_TITLE_CHARS = 30;
const FAILED_MESSAGE = "응답 생성 중 오류가 발생했습니다.";

// Only the two source-grounded answers get follow-up chips (운하 2026-12-19).
// 자료에 근거한 두 답에만 후속 질문 칩을 붙인다 (운하 2026-12-19).
const FOLLOW_UP_ROUTES = new Set(["knowledge_query", "handover_query"]);


let turnCounter = 0;
function nextTurnId(): string {
  turnCounter += 1;
  return `turn-${Date.now()}-${turnCounter}`;
}

interface SessionListApiResponse {
  sessions: Array<{
    id: string;
    title: string;
    last_message_at: string | null;
    message_count: number;
    answering?: boolean;
  }>;
  // Questions left today; null = no cap (owner). Absent from older API builds.
  // 오늘 남은 질문 수. null = 한도 없음 (owner). 예전 API 응답에는 없다.
  remaining?: number | null;
}

interface SessionDetailApiResponse {
  id: string;
  title: string;
  messages: Array<{
    id: string;
    role: string;
    content: string;
    // completed | streaming (answer still being written) | failed; absent on older API builds.
    // completed | streaming (답 작성 중) | failed. 예전 API 응답에는 없다.
    status?: string;
    metadata: {
      route?: string;
      citations?: Citation[];
      stage?: string;
      // The line the stream showed for this stage, when the stage has its own
      // (운하 2027-01-02: "웹 검색 중...").
      // 이 단계에 자기 문구가 있을 때, 스트림이 보여 준 그 문구 (운하 2027-01-02:
      // "웹 검색 중...").
      stage_label?: string;
      paid_until?: string;
      followups?: string[];
      created_file?: unknown;
      shared_files?: string[];
    };
    created_at: string;
    my_feedback: -1 | 1 | null;
    citation_feedback_markers?: number[];
  }>;
}

// Pydantic serializes created_at with six fractional digits; the HTML `datetime`
// attribute allows at most three, and live turns stamp with Date#toISOString
// (three). Re-serialize through Date so every row carries the same shape; an
// unparseable value becomes undefined and nothing is rendered (PR #55 review b).
// pydantic은 created_at을 소수 여섯 자리로 직렬화하는데 HTML `datetime` 속성은
// 최대 세 자리만 허용하고, 라이브 턴은 Date#toISOString(세 자리)으로 찍는다.
// Date를 거쳐 재직렬화해 모든 행이 같은 형태를 갖게 하고, 해석 불가 값은
// undefined로 두어 아무것도 렌더하지 않는다 (PR #55 리뷰 b).
function normalizeTimestamp(value: string): string | undefined {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

type ApiMessage = SessionDetailApiResponse["messages"][number];

function mapSessionMessages(messages: ApiMessage[], sessionId: string): ChatMessage[] {
  return messages.map((m, index) => {
    const base: ChatMessage = {
      id: m.id,
      role: m.role === "user" ? "user" : "assistant",
      content: m.content,
      status: "done",
      route: m.metadata.route,
      citations: m.metadata.citations,
      myFeedback: m.my_feedback,
      citationFeedbackMarkers: m.citation_feedback_markers ?? [],
      followUps: Array.isArray(m.metadata.followups)
        ? m.metadata.followups.filter((q): q is string => typeof q === "string")
        : undefined,
      sharedFileIds: m.metadata.shared_files,
      createdAt: normalizeTimestamp(m.created_at),
      paidUntil: m.metadata.paid_until,
      createdFile: toCreatedFile(m.metadata.created_file, sessionId, m.id),
    };
    if (m.role === "user") return base;
    if (m.status === "streaming") return { ...base, status: "streaming" };
    if (m.status === "failed") {
      // Retry resends the question this answer belonged to.
      // 다시 묻기는 이 답이 속한 질문을 다시 보낸다.
      const question = messages.slice(0, index).findLast((item) => item.role === "user");
      return { ...base, status: "error", errorMessage: FAILED_MESSAGE, retryQuery: question?.content };
    }
    return base;
  });
}

// Progress for a loaded chat whose last answer is still being written, or null.
// 불러온 대화의 마지막 답을 아직 쓰는 중이면 그 진행 상태, 아니면 null.
function restoredProgress(messages: ApiMessage[]): { label: string; stage: RagStage | null } | null {
  const last = messages.at(-1);
  if (!last || last.role === "user" || last.status !== "streaming") return null;
  const mode = last.metadata.route ? BUTTON_ROUTE_MODES[last.metadata.route] : undefined;
  if (mode) return { label: MODE_LABELS[mode], stage: null };
  const stage = last.metadata.stage && isRagStage(last.metadata.stage) ? last.metadata.stage : "routing";
  return { label: last.metadata.stage_label ?? STAGE_LABELS[stage], stage };
}

interface UploadApiResponse {
  attachments: Array<{ id: string; name: string; chars: number; parse_status: "parsed" | "failed" }>;
}

export function useChatStream() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [ragLabel, setRagLabel] = useState<string | null>(null);
  const [ragStage, setRagStage] = useState<RagStage | null>(null);
  const [attachments, setAttachments] = useState<AttachmentChip[]>([]);
  // undefined until the server says (session list or done event): a fixed guess
  // showed members the wrong count (2026-12-13). null = no daily cap.
  // 서버가 알려 주기 전(세션 목록·done)까지 undefined. 고정값 추측은 일반 부원에게
  // 틀린 수를 보였다 (2026-12-13). null = 하루 제한 없음.
  const [remaining, setRemaining] = useState<number | null | undefined>(undefined);
  // The chat on screen whose saved answer is still being written (checked every POLL_MS).
  // 화면의 대화 중 저장된 답을 아직 쓰는 대화 (POLL_MS마다 확인).
  const [pollingId, setPollingId] = useState<string | null>(null);
  // The live answer stream this page is reading, if any. Aborting it only stops this
  // page listening — the server keeps writing and saves the answer.
  // 이 화면이 읽고 있는 라이브 답변 스트림. abort해도 이 화면만 듣기를 멈추고, 서버는
  // 계속 써서 답을 저장한다.
  const liveRef = useRef<AbortController | null>(null);
  // Client-side abort for the follow-up chips fetch (a new turn or chat cancels it).
  // 후속 질문 칩 요청의 클라이언트 abort (새 턴·대화 전환이 취소한다).
  const followUpsAbortRef = useRef<AbortController | null>(null);
  const cancelFollowUps = useCallback(() => {
    followUpsAbortRef.current?.abort();
    followUpsAbortRef.current = null;
  }, []);
  // One answer at a time per chat: the chat on screen is busy while its answer is open.
  // 대화마다 답은 한 번에 하나: 화면의 대화는 답이 열려 있는 동안 바쁘다.
  const isStreaming = messages.some((m) => m.role === "assistant" && m.status === "streaming");
  // Lets sendMessage read the *latest* session id without depending on
  // (and being torn down/rebuilt by) activeSessionId — ChatComposer holds
  // onSend across renders via a stable callback identity.
  // sendMessage가 activeSessionId에 의존(해서 그때마다 재생성)하지 않고도
  // 최신 세션 id를 읽게 한다 — ChatComposer는 onSend를 안정적인 콜백
  // identity로 여러 렌더에 걸쳐 들고 있는다.
  const activeSessionIdRef = useRef<string | null>(null);
  activeSessionIdRef.current = activeSessionId;
  // Latest list for callbacks that need the value before an update (rename rollback).
  // 갱신 전 값이 필요한 콜백용 최신 목록 (이름 바꾸기 되돌리기).
  const sessionsRef = useRef<SessionSummary[]>([]);
  sessionsRef.current = sessions;
  // Read once, before the effect below clears the key for the empty first render.
  // 아래 effect가 빈 첫 렌더 때문에 키를 지우기 전에 한 번 읽는다.
  const restoreIdRef = useRef<string | null>(storedSessionId());

  const loadSessions = useCallback(async () => {
    const res = await fetch("/api/sessions");
    if (!res.ok) return;
    const body = (await res.json()) as SessionListApiResponse;
    if (body.remaining !== undefined) setRemaining(body.remaining);
    setSessions(
      body.sessions.map((s) => ({
        id: s.id,
        title: s.title,
        lastMessageAt: s.last_message_at,
        messageCount: s.message_count,
        answering: s.answering ?? false,
      })),
    );
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  // Keep the sidebar's "답변 중" marks and titles current while any chat is answering.
  // 답하는 대화가 있는 동안 사이드바의 "답변 중" 표시와 제목을 최신으로 유지한다.
  const anyAnswering = sessions.some((s) => s.answering);
  useEffect(() => {
    if (!anyAnswering) return;
    const timer = setTimeout(() => void loadSessions(), LIST_POLL_MS);
    return () => clearTimeout(timer);
  }, [sessions, anyAnswering, loadSessions]);

  // Put a chat at the top of the sidebar, marked as answering, as soon as its turn
  // starts — a new chat gets the same first title the server stores.
  // 턴이 시작되면 대화를 사이드바 맨 위에 답변 중으로 올린다 — 새 대화는 서버가 저장하는
  // 것과 같은 첫 제목을 쓴다.
  const markAnswering = useCallback((id: string, question: string) => {
    const now = new Date().toISOString();
    setSessions((prev) => {
      const current = prev.find((s) => s.id === id);
      const entry: SessionSummary = current
        ? { ...current, answering: true, lastMessageAt: now, messageCount: current.messageCount + 2 }
        : {
            id,
            title: question.slice(0, SESSION_TITLE_CHARS),
            lastMessageAt: now,
            messageCount: 2,
            answering: true,
          };
      return [entry, ...prev.filter((s) => s.id !== id)];
    });
  }, []);

  const stopListening = useCallback(() => {
    liveRef.current?.abort();
    liveRef.current = null;
    setPollingId(null);
    setRagLabel(null);
    setRagStage(null);
  }, []);

  // Show a loaded chat; returns whether its last answer is still being written.
  // 불러온 대화를 보여 준다. 마지막 답을 아직 쓰는 중인지 돌려준다.
  const showSession = useCallback((body: SessionDetailApiResponse) => {
    setMessages(mapSessionMessages(body.messages, body.id));
    const progress = restoredProgress(body.messages);
    setRagLabel(progress?.label ?? null);
    setRagStage(progress?.stage ?? null);
    return progress !== null;
  }, []);

  useEffect(() => {
    if (!pollingId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const res = await fetch(`/api/sessions/${pollingId}`).catch(() => null);
      if (stopped) return;
      if (res?.ok) {
        const body = (await res.json()) as SessionDetailApiResponse;
        if (stopped || activeSessionIdRef.current !== pollingId) return;
        if (!showSession(body)) {
          setPollingId(null);
          void loadSessions();
          return;
        }
      }
      timer = setTimeout(() => void check(), POLL_MS);
    };
    timer = setTimeout(() => void check(), POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pollingId, showSession, loadSessions]);

  const newChat = useCallback(() => {
    stopListening();
    cancelFollowUps();
    setActiveSessionId(null);
    activeSessionIdRef.current = null;
    setMessages([]);
    setAttachments([]);
  }, [stopListening, cancelFollowUps]);

  // Resolves to whether the conversation opened, so a caller that needs it open
  // (picking messages for an export) can stop when it did not.
  // 대화가 열렸는지를 돌려준다. 열려 있어야 하는 호출자(내보낼 메시지 고르기)가 실패했을 때
  // 멈출 수 있다.
  const selectSession = useCallback(
    async (id: string): Promise<boolean> => {
      stopListening();
      cancelFollowUps();
      const res = await fetch(`/api/sessions/${id}`);
      if (!res.ok) return false;
      const body = (await res.json()) as SessionDetailApiResponse;
      setActiveSessionId(body.id);
      activeSessionIdRef.current = body.id;
      setAttachments([]);
      if (showSession(body)) setPollingId(body.id);
      return true;
    },
    [stopListening, showSession, cancelFollowUps],
  );

  // Fires after a stream's `done` event. The just-finished turn's messages
  // still carry client-only turn ids (nextTurnId) — this swaps the whole
  // list for the DB-backed rows (real ids, `my_feedback`) so feedback
  // buttons have something to PUT/DELETE against. Guarded by session id so a
  // user who already switched sessions before this resolves doesn't have
  // their new session's messages clobbered by a stale response.
  // 스트림 `done` 이벤트 후 실행된다. 방금 끝난 턴의 메시지는 아직 클라이언트
  // 전용 턴 id(nextTurnId)를 가지므로, DB 기반 행(실제 id·`my_feedback`)으로
  // 전체 목록을 교체해 피드백 버튼이 PUT/DELETE할 대상을 갖게 한다. 이 응답이
  // 오기 전에 사용자가 다른 세션으로 이동했다면 그 새 세션의 메시지를 stale
  // 응답이 덮어쓰지 않도록 세션 id로 가드한다.
  const refreshMessages = useCallback(
    async (sessionId: string): Promise<ChatMessage | null> => {
      const res = await fetch(`/api/sessions/${sessionId}`);
      if (!res.ok) return null;
      const body = (await res.json()) as SessionDetailApiResponse;
      if (activeSessionIdRef.current !== sessionId) return null;
      const refreshed = mapSessionMessages(body.messages, body.id);
      setMessages((prev) => {
        const next = [...refreshed];
        // The offer buttons are live-stream-only (webapp-spec S27), so
        // mapSessionMessages never restores `offer` from metadata — but this
        // internal id swap runs right after `done` and must not eat a
        // just-offered turn's buttons. Carry the live turn's offer state (and
        // its retryQuery, which holds the original question to resend) onto
        // the refreshed last assistant row.
        // 제안 버튼은 라이브 스트림 전용이라(webapp-spec S27)
        // mapSessionMessages는 metadata에서 `offer`를 복원하지 않는다 — 그런데
        // 이 내부 id 교체는 `done` 직후 실행되므로 방금 제안된 턴의 버튼을
        // 지워버리면 안 된다. 라이브 턴의 offer 상태(와 재전송할 원 질문이 든
        // retryQuery)를 새로고침된 마지막 assistant 행으로 옮긴다.
        const prevLast = prev[prev.length - 1];
        const nextLast = next[next.length - 1];
        if (prevLast?.role === "assistant" && prevLast.offer && nextLast?.role === "assistant") {
          next[next.length - 1] = {
            ...nextLast,
            offer: prevLast.offer,
            offerConsumed: prevLast.offerConsumed,
            retryQuery: prevLast.retryQuery,
          };
        }
        return next;
      });
      const lastAssistant = [...refreshed].reverse().find((message) => message.role === "assistant");
      return lastAssistant ?? null;
    },
    [],
  );

  const patchMessageById = useCallback((id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }, []);

  // Follow-up chips arrive after the answer is already on screen (운하 2026-12-19).
  // 후속 질문 칩은 답이 이미 화면에 뜬 뒤에 온다 (운하 2026-12-19).
  const loadFollowUps = useCallback(
    async (messageId: string) => {
      if (!isPersistedMessageId(messageId)) return;
      cancelFollowUps();
      const controller = new AbortController();
      followUpsAbortRef.current = controller;
      try {
        const res = await fetch(`/api/messages/${messageId}/followups`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const body = (await res.json()) as { questions?: unknown };
        const questions = Array.isArray(body.questions)
          ? body.questions.filter((q): q is string => typeof q === "string")
          : [];
        if (controller.signal.aborted) return;
        patchMessageById(messageId, { followUps: questions });
      } catch {
        // Aborted or failed: no chips; the answer is already shown.
        // 취소·실패: 칩 없음. 답은 이미 표시됐다.
      } finally {
        if (followUpsAbortRef.current === controller) followUpsAbortRef.current = null;
      }
    },
    [cancelFollowUps, patchMessageById],
  );

  const deleteSession = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
      if (!res.ok) return;
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeSessionIdRef.current === id) newChat();
    },
    [newChat],
  );

  // Shows the new name at once and puts the old one back if saving fails.
  // 새 이름을 바로 보여 주고, 저장에 실패하면 예전 이름으로 되돌린다.
  const renameSession = useCallback(async (id: string, title: string) => {
    const setTitle = (next: string) =>
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: next } : s)));
    const previous = sessionsRef.current.find((s) => s.id === id)?.title;
    setTitle(title);
    const res = await fetch(`/api/sessions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    }).catch(() => null);
    if (res?.ok) {
      const body = (await res.json()) as { title: string };
      setTitle(body.title);
    } else if (previous !== undefined) {
      setTitle(previous);
    }
  }, []);

  // Uploads in flight. Pictures are read by the local model at upload (~10 s each), so
  // the composer holds sending until they land (ADR-034, 2026-12-10).
  // 진행 중인 업로드 수. 사진은 업로드 때 로컬 모델이 읽어(장당 약 10초) 끝날 때까지
  // 입력창이 보내기를 막는다 (ADR-034, 2026-12-10).
  const [attachingCount, setAttachingCount] = useState(0);

  const uploadFiles = useCallback(async (files: FileList) => {
    const form = new FormData();
    for (const file of Array.from(files)) form.append("files", file);
    setAttachingCount((n) => n + 1);
    try {
      const res = await fetch("/api/uploads", { method: "POST", body: form });
      if (!res.ok) {
        // e.g. a member attaching a PDF: say why instead of doing nothing.
        // 예: 일반 부원이 PDF를 첨부 — 아무 일 없는 대신 이유를 알린다.
        const err = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        flashToast(err?.error?.message ?? "첨부하지 못했습니다.");
        return;
      }
      const body = (await res.json()) as UploadApiResponse;
      setAttachments((prev) => [
        ...prev,
        ...body.attachments.map((a) => ({ id: a.id, name: a.name, chars: a.chars, parseStatus: a.parse_status })),
      ]);
    } catch {
      flashToast("첨부하지 못했습니다.");
    } finally {
      setAttachingCount((n) => n - 1);
    }
  }, []);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  // Reopen this tab's chat after a refresh; remember whichever chat is on screen.
  // 새로고침 뒤 이 탭의 대화를 다시 열고, 화면에 뜬 대화를 기억한다.
  useEffect(() => {
    const id = restoreIdRef.current;
    restoreIdRef.current = null;
    if (id) void selectSession(id);
  }, [selectSession]);

  // Quick navigation (Ctrl+K) asks this tab to open a session (운하 2026-12-18).
  // 빠른 이동(Ctrl+K)이 이 탭에 대화를 열어 달라고 할 때 (운하 2026-12-18).
  useEffect(() => {
    const onOpenSession = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id === "string" && id) void selectSession(id);
    };
    window.addEventListener("dajung:open-session", onOpenSession);
    return () => window.removeEventListener("dajung:open-session", onOpenSession);
  }, [selectSession]);

  useEffect(() => {
    storeSessionId(activeSessionId);
  }, [activeSessionId]);

  const sendMessage = useCallback(
    async (text: string, attachmentIds: string[] = [], mode?: FallbackMode) => {
      const turnId = nextTurnId();
      const userMessageId = `${turnId}-user`;
      const assistantMessageId = `${turnId}-assistant`;
      // Client clock stands in until the post-`done` refresh brings the DB
      // created_at (webapp-spec S29).
      // `done` 후 새로고침이 DB created_at을 가져올 때까지 클라이언트 시각으로
      // 대신한다 (webapp-spec S29).
      const createdAt = new Date().toISOString();
      cancelFollowUps();

      setMessages((prev) => [
        ...prev,
        { id: userMessageId, role: "user", content: text, status: "done", createdAt },
        {
          id: assistantMessageId,
          role: "assistant",
          content: "",
          status: "streaming",
          retryQuery: text,
          createdAt,
        },
      ]);
      setRagLabel(mode ? MODE_LABELS[mode] : STAGE_LABELS.routing);
      setRagStage(mode ? null : "routing");
      const live = new AbortController();
      liveRef.current?.abort();
      liveRef.current = live;
      // False once the user left this chat (another chat, a new chat): stop touching the screen.
      // 사용자가 이 대화를 떠나면(다른 대화, 새 채팅) false: 화면을 더는 건드리지 않는다.
      const isLive = () => liveRef.current === live;
      const continuing = activeSessionIdRef.current;

      const patchAssistant = (patch: Partial<ChatMessage>) =>
        setMessages((prev) => prev.map((m) => (m.id === assistantMessageId ? { ...m, ...patch } : m)));

      try {
        const res = await fetch("/api/chat/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: text,
            session_id: activeSessionIdRef.current ?? undefined,
            attachment_ids: attachmentIds,
            // Omitted for normal turns — the backend defaults to "rag".
            // 일반 턴에서는 생략 — 백엔드 기본값이 "rag"다.
            ...(mode ? { mode } : {}),
          }),
          signal: live.signal,
        });

        if (!res.body || !(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
          const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(body?.error?.message ?? FAILED_MESSAGE);
        }
        if (continuing && isLive()) markAnswering(continuing, text);

        for await (const event of readChatSSEStream(res.body)) {
          if (!isLive()) break;
          switch (event.type) {
            case "session":
              markAnswering(event.session_id, text);
              setActiveSessionId(event.session_id);
              // The `done` handler below reads this ref, and both events can
              // land in the same synchronous SSE-processing tick — mutate it
              // directly so a brand-new chat's first refreshMessages() guard
              // check isn't comparing against a stale (pre-render) null.
              // 아래 `done` 핸들러가 이 ref를 읽는데, 두 이벤트가 같은 동기
              // SSE 처리 틱 안에 올 수 있다 — 새 채팅 첫 턴의 refreshMessages()
              // 가드 체크가 (리렌더 전) stale한 null과 비교하지 않도록 직접
              // mutate한다.
              activeSessionIdRef.current = event.session_id;
              break;
            case "status":
              // A button turn only ever gets the "routing" status: keep its
              // fixed label instead (webapp-spec S27 "진행표시 간소화").
              // 버튼 턴에는 "routing" status만 온다. 고정 라벨을 그대로 둔다
              // (webapp-spec S27 "진행표시 간소화").
              if (!mode) {
                setRagLabel(event.label);
                if (isRagStage(event.stage)) setRagStage(event.stage);
              }
              break;
            case "route":
              patchAssistant({ route: event.route });
              break;
            case "token":
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantMessageId ? { ...m, content: m.content + event.text } : m)),
              );
              break;
            case "citations":
              patchAssistant({ citations: event.citations });
              break;
            case "file":
              // The card shows as soon as the file is saved; the reload after
              // `done` brings the same record from the message metadata.
              // 파일이 저장되면 바로 카드가 보인다. `done` 뒤의 다시 읽기는 메시지
              // metadata에서 같은 기록을 가져온다.
              patchAssistant({
                createdFile: toCreatedFile(event.file, event.session_id, event.message_id),
              });
              break;
            case "done":
              patchAssistant({ status: "done", offer: event.offer, paidUntil: event.paid_until });
              setRemaining(event.remaining);
              void loadSessions();
              void refreshMessages(event.session_id).then((last) => {
                if (
                  isLive() &&
                  last &&
                  last.route &&
                  FOLLOW_UP_ROUTES.has(last.route) &&
                  last.status === "done" &&
                  last.followUps === undefined &&
                  isPersistedMessageId(last.id)
                ) {
                  void loadFollowUps(last.id);
                }
              });
              break;
            case "error":
              patchAssistant({ status: "error", errorMessage: event.error.message });
              break;
          }
        }
      } catch (error) {
        // Leaving the chat aborts this request on purpose — not an error to show.
        // 대화를 떠나면 일부러 이 요청을 abort한다 — 보여 줄 오류가 아니다.
        if (isLive()) {
          patchAssistant({
            status: "error",
            errorMessage: error instanceof Error ? error.message : FAILED_MESSAGE,
          });
        }
      } finally {
        if (isLive()) {
          liveRef.current = null;
          setRagLabel(null);
          setRagStage(null);
        }
      }
    },
    [loadSessions, refreshMessages, markAnswering, cancelFollowUps, loadFollowUps],
  );

  // Attachments already linked to the failed user message can't be reused
  // (uploads.py: an Attachment with message_id set is rejected) — retry
  // resends the question text only, as a fresh turn.
  // 실패한 user 메시지에 이미 연결된 첨부는 재사용 불가(uploads.py: message_id
  // 설정된 Attachment는 거부) — retry는 질문 텍스트만 새 턴으로 재전송한다.
  const retry = useCallback(
    (messageId: string) => {
      setMessages((prev) => {
        const target = prev.find((m) => m.id === messageId);
        if (target?.retryQuery) void sendMessage(target.retryQuery);
        return prev;
      });
    },
    [sendMessage],
  );

  // Offer button click (webapp-spec S27): resend the original question as a
  // brand-new turn with the picked mode, and mark the offer consumed so both
  // buttons disable immediately. Same read-inside-setMessages shape as
  // `retry` above — the functional update doubles as the double-click guard
  // (the second click sees offerConsumed already true and no-ops).
  // 제안 버튼 클릭 (webapp-spec S27): 원 질문을 선택한 mode의 완전한 새 턴으로
  // 재전송하고, offer를 소비 처리해 두 버튼을 즉시 비활성화한다. 위 `retry`와
  // 같은 setMessages 내부 읽기 형태 — 함수형 업데이트가 더블클릭 가드를 겸한다
  // (두 번째 클릭은 이미 true인 offerConsumed를 보고 아무것도 안 한다).
  const acceptOffer = useCallback(
    (messageId: string, mode: FallbackMode) => {
      setMessages((prev) => {
        const target = prev.find((m) => m.id === messageId);
        if (!target?.offer || target.offerConsumed || !target.retryQuery) return prev;
        void sendMessage(target.retryQuery, [], mode);
        return prev.map((m) => (m.id === messageId ? { ...m, offerConsumed: true } : m));
      });
    },
    [sendMessage],
  );

  const sendWithAttachments = useCallback(
    (text: string) => {
      const ids = attachments.map((a) => a.id);
      setAttachments([]);
      void sendMessage(text, ids);
    },
    [attachments, sendMessage],
  );

  // Same-button re-click clears the vote (DELETE); the other button swaps it
  // (PUT upsert, S13 handles the overwrite). Optimistic + rollback, same
  // shape as usePantry's updateItem (webapp-spec S14 "S5 pattern").
  // 같은 버튼 재클릭은 투표 취소(DELETE), 반대 버튼은 교체(PUT upsert, S13가
  // 덮어쓰기 처리). 낙관적 업데이트+롤백, usePantry의 updateItem과 동일한
  // 형태(webapp-spec S14 "S5 pattern").
  const setFeedback = useCallback(
    async (messageId: string, rating: -1 | 1) => {
      if (!isPersistedMessageId(messageId)) return;
      const previous = messages.find((m) => m.id === messageId)?.myFeedback ?? null;
      const next = previous === rating ? null : rating;
      patchMessageById(messageId, { myFeedback: next });

      try {
        const res =
          next === null
            ? await fetch(`/api/messages/${messageId}/feedback`, { method: "DELETE" })
            : await fetch(`/api/messages/${messageId}/feedback`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rating: next }),
              });
        if (!res.ok) throw new Error("feedback update failed");
      } catch {
        patchMessageById(messageId, { myFeedback: previous });
      }
    },
    [messages, patchMessageById],
  );

  // The optional reason after a 👎 (2026-12-10): the same upsert with a comment.
  // Returns whether it was saved so the box can say thanks or keep the text.
  // 👎 뒤 선택 이유 (2026-12-10): comment를 붙인 같은 upsert. 저장 여부를 돌려줘
  // 상자가 감사 인사를 하거나 글을 그대로 둔다.
  const sendFeedbackReason = useCallback(async (messageId: string, comment: string) => {
    if (!isPersistedMessageId(messageId)) return false;
    try {
      const res = await fetch(`/api/messages/${messageId}/feedback`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: -1, comment }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }, []);

  // Per-citation “안 맞아요” toggle (운하 결정 2026-12-19): separate from 👍/👎,
  // optimistic PUT/DELETE with rollback on failure.
  // 인용별 “안 맞아요” 토글 (운하 결정 2026-12-19): 👍/👎와 별개, 낙관적
  // PUT/DELETE, 실패하면 되돌린다.
  const setCitationFeedback = useCallback(
    async (messageId: string, marker: number) => {
      if (!isPersistedMessageId(messageId)) return;
      const previous = messages.find((m) => m.id === messageId)?.citationFeedbackMarkers ?? [];
      const marked = previous.includes(marker);
      const next = marked
        ? previous.filter((value) => value !== marker)
        : [...previous, marker].sort((a, b) => a - b);
      patchMessageById(messageId, { citationFeedbackMarkers: next });

      try {
        const res = await fetch(`/api/messages/${messageId}/citations/${marker}/feedback`, {
          method: marked ? "DELETE" : "PUT",
        });
        if (!res.ok) throw new Error("citation feedback update failed");
      } catch {
        patchMessageById(messageId, { citationFeedbackMarkers: previous });
      }
    },
    [messages, patchMessageById],
  );

  return {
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
    attaching: attachingCount > 0,
    removeAttachment,
    sendMessage: sendWithAttachments,
    retry,
    setFeedback,
    sendFeedbackReason,
    setCitationFeedback,
    acceptOffer,
  };
}
