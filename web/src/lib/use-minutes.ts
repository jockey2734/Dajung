"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type Changes, type Draft, changesSince, savedState, toDraft } from "@/lib/minutes";
import type {
  MinutesDraftState,
  MinutesKind,
  MinutesListItem,
  MinutesOut,
  MinutesRoster,
  MinutesState,
  MinutesVersionOut,
  MinutesVersionSummary,
} from "@/types/minutes";

// Loading and saving for the 회의록 page (ADR-048).
// 회의록 페이지의 불러오기와 저장 (ADR-048).

export const AUTOSAVE_MS = 1_000;
export const DRAFT_POLL_MS = 2_000;
export const INDEX_POLL_MS = 3_000;

const DRAFT_FAILED = "초안을 쓰지 못했습니다. 잠시 뒤에 다시 눌러 주세요.";
const FINAL_FAILED = "확정하지 못했습니다. 잠시 뒤에 다시 눌러 주세요.";
const JSON_HEADERS = { "Content-Type": "application/json" };

export class MinutesError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(url: string, fallback: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = fallback;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      message = body.error?.message ?? fallback;
    } catch {
      // Not our error shape (a gateway page): keep the fallback.
      // 우리 오류 모양이 아니다 (게이트웨이 화면 등). 기본 문구를 쓴다.
    }
    throw new MinutesError(message, res.status);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const patch = (body: unknown): RequestInit => ({
  method: "PATCH",
  headers: JSON_HEADERS,
  body: JSON.stringify(body),
});

const urlOf = (id: string) => `/api/minutes/${encodeURIComponent(id)}`;

export function listMinutes(): Promise<MinutesListItem[]> {
  return request("/api/minutes", "회의록 목록을 불러오지 못했습니다.");
}

export function getRoster(semester?: string): Promise<MinutesRoster> {
  const query = semester ? `?semester=${encodeURIComponent(semester)}` : "";
  return request(`/api/minutes/roster${query}`, "집행부 명단을 불러오지 못했습니다.");
}

export function createMinutes(input: { meeting_date: string; kind: MinutesKind }): Promise<MinutesOut> {
  return request("/api/minutes", "회의록을 만들지 못했습니다.", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(input),
  });
}

export function deleteMinutes(id: string): Promise<void> {
  return request(urlOf(id), "회의록을 지우지 못했습니다.", { method: "DELETE" });
}

export function listVersions(id: string): Promise<MinutesVersionSummary[]> {
  return request(`${urlOf(id)}/versions`, "수정 기록을 불러오지 못했습니다.");
}

export function getVersion(id: string, version: number): Promise<MinutesVersionOut> {
  return request(`${urlOf(id)}/versions/${version}`, "그 판을 불러오지 못했습니다.");
}

export const finalFileUrl = (id: string, format: "docx" | "pdf") => `${urlOf(id)}/files/${format}`;

export type SaveState =
  | { kind: "saved" }
  | { kind: "waiting" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  // Someone else saved first. Nothing more is sent until the page is loaded again.
  // 다른 사람이 먼저 저장했다. 다시 불러올 때까지 더 보내지 않는다.
  | { kind: "conflict"; message: string };

/**
 * One meeting, saved as it is typed into: a second after the last edit, only the fields
 * that changed, one request at a time.
 *
 * 회의 한 건. 적는 대로 저장한다: 마지막 고침에서 1초 뒤, 바뀐 항목만, 한 번에 한 요청씩.
 */
export function useMinutes(id: string) {
  const [doc, setDoc] = useState<MinutesOut | null>(null);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [memo, setMemoState] = useState("");
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [loadError, setLoadError] = useState<string | null>(null);

  // The save loop reads the newest values from refs, never from an old render.
  // 저장은 지난 렌더가 아니라 ref의 최신 값을 읽는다.
  const latest = useRef<{ doc: MinutesOut; saved: MinutesState; draft: Draft; memo: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<void> | null>(null);
  const blocked = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await request<MinutesOut>(urlOf(id), "회의록을 불러오지 못했습니다.");
      const fresh = toDraft(next);
      latest.current = { doc: next, saved: savedState(next), draft: fresh, memo: next.memo ?? "" };
      blocked.current = false;
      setDoc(next);
      setDraftState(fresh);
      setMemoState(next.memo ?? "");
      setSave({ kind: "saved" });
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "회의록을 불러오지 못했습니다.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const pending = useCallback((): { changes: Changes; memo: boolean } | null => {
    const now = latest.current;
    if (!now || blocked.current) return null;
    const changes = changesSince(now.saved, now.draft, now.doc.semester);
    const memoChanged = now.doc.can_see_source && now.memo !== (now.doc.memo ?? "");
    return Object.keys(changes).length > 0 || memoChanged ? { changes, memo: memoChanged } : null;
  }, []);

  const flush = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (running.current) return running.current;
    if (!pending()) {
      // Typed and taken back: nothing to send.
      // 적었다가 되돌렸다. 보낼 것이 없다.
      if (!blocked.current) setSave({ kind: "saved" });
      return Promise.resolve();
    }

    const loop = async () => {
      setSave({ kind: "saving" });
      try {
        for (let work = pending(); work && latest.current; work = pending()) {
          const now = latest.current;
          if (Object.keys(work.changes).length > 0) {
            const out = await request<MinutesOut>(
              urlOf(id),
              "저장하지 못했습니다.",
              patch({ ...work.changes, base_saved_at: now.doc.saved_at }),
            );
            // Keep what this page knows about the memo: taking the server's here would hide
            // someone else's memo edit from the check on the next memo save.
            // 메모는 이 화면이 알던 값을 지킨다. 여기서 서버 값을 받으면 다른 사람의 메모
            // 고침을 다음 메모 저장 때 알아채지 못한다.
            now.doc = { ...out, memo: now.doc.memo, memo_rev: now.doc.memo_rev };
            now.saved = { ...now.saved, ...work.changes };
          }
          if (work.memo) {
            const sent = now.memo;
            const out = await request<MinutesOut>(
              `${urlOf(id)}/source`,
              "메모를 저장하지 못했습니다.",
              patch({ memo: sent, base_memo_rev: now.doc.memo_rev }),
            );
            now.doc = { ...now.doc, memo: sent, memo_rev: out.memo_rev };
          }
          setDoc(now.doc);
        }
        setSave({ kind: "saved" });
      } catch (e) {
        const message = e instanceof MinutesError ? e.message : "저장하지 못했습니다. 연결을 확인해 주세요.";
        if (e instanceof MinutesError && e.status === 409) {
          blocked.current = true;
          setSave({ kind: "conflict", message });
        } else {
          setSave({ kind: "failed", message });
        }
      } finally {
        running.current = null;
      }
    };
    running.current = loop();
    return running.current;
  }, [id, pending]);

  const touch = useCallback(() => {
    if (blocked.current) return;
    if (!running.current) setSave({ kind: "waiting" });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);

  const edit = useCallback(
    (change: (draft: Draft) => Draft) => {
      const now = latest.current;
      if (!now) return;
      now.draft = change(now.draft);
      setDraftState(now.draft);
      touch();
    },
    [touch],
  );

  const setMemo = useCallback(
    (text: string) => {
      const now = latest.current;
      if (!now) return;
      now.memo = text;
      setMemoState(text);
      touch();
    },
    [touch],
  );

  // --- the AI draft: started here, written on the server, asked about until it ends ---
  // --- AI 초안: 여기서 시작하고 서버가 쓴다. 끝날 때까지 물어본다 ---
  // Polling waits for "running": before the start is accepted the server still tells about
  // the draft before this one.
  // "running"이 되어야 묻기 시작한다. 시작이 받아들여지기 전에는 서버가 지난 초안을 말한다.
  const [drafting, setDrafting] = useState<"starting" | "running" | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const startDraft = useCallback(async () => {
    setDraftError(null);
    setDrafting("starting");
    try {
      await flush();
      // Not everything was saved: the save message already says why.
      // 다 저장되지 않았다. 까닭은 저장 안내가 이미 말한다.
      const now = latest.current;
      if (!now || blocked.current || pending()) {
        setDrafting(null);
        return;
      }
      await request<MinutesDraftState>(`${urlOf(id)}/draft`, DRAFT_FAILED, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ base_saved_at: now.doc.saved_at, base_memo_rev: now.doc.memo_rev }),
      });
      setDrafting("running");
    } catch (e) {
      setDraftError(e instanceof MinutesError ? e.message : DRAFT_FAILED);
      setDrafting(null);
    }
  }, [flush, id, pending]);

  // A page opened again while the draft is being written waits for it too.
  // 초안을 쓰는 중에 다시 연 화면도 함께 기다린다.
  const canDraft = doc?.can_see_source ?? false;
  useEffect(() => {
    if (!canDraft) return;
    request<MinutesDraftState>(`${urlOf(id)}/draft`, DRAFT_FAILED)
      .then((state) => state.status === "running" && setDrafting("running"))
      .catch(() => undefined);
  }, [canDraft, id]);

  useEffect(() => {
    if (drafting !== "running") return;
    let stopped = false;
    const poll = setInterval(async () => {
      let state: MinutesDraftState;
      try {
        state = await request<MinutesDraftState>(`${urlOf(id)}/draft`, DRAFT_FAILED);
      } catch {
        // A dropped connection: ask again next time.
        // 연결이 끊겼다. 다음 번에 다시 묻는다.
        return;
      }
      if (stopped || state.status === "running") return;
      stopped = true;
      clearInterval(poll);
      if (state.status === "done") {
        // The memo may have been typed into meanwhile; save it before loading.
        // 그 사이 메모를 더 적었을 수 있다. 불러오기 전에 저장한다.
        await flush();
        await load();
      } else setDraftError(state.message ?? DRAFT_FAILED);
      setDrafting(null);
    }, DRAFT_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(poll);
    };
  }, [drafting, flush, id, load]);

  // --- confirming: Word, PDF and search take what is saved now ---
  // --- 확정: 지금 저장된 것으로 Word와 PDF를 만들고 검색에 넣는다 ---
  const [finalizing, setFinalizing] = useState(false);
  const [finalError, setFinalError] = useState<string | null>(null);

  const finalize = useCallback(async () => {
    setFinalError(null);
    setFinalizing(true);
    try {
      await flush();
      const now = latest.current;
      if (!now || blocked.current || pending()) return;
      const out = await request<MinutesOut>(`${urlOf(id)}/final`, FINAL_FAILED, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ base_saved_at: now.doc.saved_at }),
      });
      now.doc = { ...out, memo: now.doc.memo, memo_rev: now.doc.memo_rev };
      setDoc(now.doc);
    } catch (e) {
      const message = e instanceof MinutesError ? e.message : FINAL_FAILED;
      if (e instanceof MinutesError && e.status === 409) {
        blocked.current = true;
        setSave({ kind: "conflict", message });
      } else setFinalError(message);
    } finally {
      setFinalizing(false);
    }
  }, [flush, id, pending]);

  // Search takes the confirmed minutes in the background; ask until it is done.
  // 검색에는 뒤에서 들어간다. 끝날 때까지 물어본다.
  const indexing = doc?.index_status === "pending";
  useEffect(() => {
    if (!indexing) return;
    const poll = setInterval(async () => {
      try {
        const { index_status } = await request<MinutesOut>(urlOf(id), FINAL_FAILED);
        const now = latest.current;
        if (!now || index_status === "pending") return;
        // Only this field: the rest would undo what is being typed.
        // 이 항목만 받는다. 나머지를 받으면 적는 중인 것이 되돌아간다.
        now.doc = { ...now.doc, index_status };
        setDoc(now.doc);
      } catch {
        // A dropped connection: ask again next time.
        // 연결이 끊겼다. 다음 번에 다시 묻는다.
      }
    }, INDEX_POLL_MS);
    return () => clearInterval(poll);
  }, [id, indexing]);

  // Leaving for another page sends what is left; closing the tab asks first.
  // 다른 페이지로 가면 남은 것을 보낸다. 탭을 닫을 때는 먼저 묻는다.
  useEffect(
    () => () => {
      if (pending()) void flush();
    },
    [flush, pending],
  );
  const unsaved = save.kind !== "saved";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return {
    doc,
    draft,
    memo,
    save,
    loadError,
    edit,
    setMemo,
    flush,
    reload: load,
    drafting: drafting !== null,
    draftError,
    startDraft,
    finalizing,
    finalError,
    finalize,
  };
}
