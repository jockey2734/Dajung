"use client";

import { useCallback, useEffect, useState } from "react";
import { POLL_LIMIT_MS, POLL_MS } from "@/lib/use-info";
import type { NoteOut, NoteResult, NoteVersionOut, NoteVersionSummary } from "@/types/notes";

// Folder names on the server → what the editor shows (ADR-036).
// 서버 폴더 이름 → 편집 화면에 보일 이름 (ADR-036).
export const FOLDER_LABELS: Record<string, string> = {
  budget: "예산",
  checklists: "체크리스트",
  coffee: "커피",
  equipment: "도구",
  handover: "인수인계",
  history: "동아리 역사",
  rules: "규칙",
  tea: "차",
};

export function folderLabel(folder: string): string {
  return FOLDER_LABELS[folder] ?? folder;
}

export const MAX_NOTE_CHARS = 100_000;

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

async function noteResult(res: Response, fallback: string): Promise<NoteResult> {
  if (!res.ok) {
    return { ok: false, conflict: res.status === 409, message: await errorMessage(res, fallback) };
  }
  return { ok: true, note: (await res.json()) as NoteOut };
}

const json = { "Content-Type": "application/json" };

export async function listFolders(): Promise<string[]> {
  const res = await fetch("/api/notes/folders");
  if (!res.ok) throw new Error(await errorMessage(res, "폴더 목록을 불러오지 못했습니다."));
  return (await res.json()) as string[];
}

export async function createNote(input: {
  folder: string;
  name: string;
  body: string;
}): Promise<NoteResult> {
  return noteResult(
    await fetch("/api/notes", { method: "POST", headers: json, body: JSON.stringify(input) }),
    "노트를 만들지 못했습니다.",
  );
}

// One note: load, save, re-index polling, and its version history.
// 노트 하나: 불러오기·저장·반영 확인·판 기록.
export function useNote(docId: string) {
  const [note, setNote] = useState<NoteOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stoppedFor, setStoppedFor] = useState<string | null>(null);
  const base = `/api/notes/${encodeURIComponent(docId)}`;

  const load = useCallback(async () => {
    const res = await fetch(base);
    if (!res.ok) throw new Error(await errorMessage(res, "노트를 불러오지 못했습니다."));
    setNote((await res.json()) as NoteOut);
  }, [base]);

  useEffect(() => {
    load()
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "노트를 불러오지 못했습니다."),
      )
      .finally(() => setLoading(false));
  }, [load]);

  // Ask again every 5 s while the saved version is being indexed, for at most 2 minutes.
  // 저장한 판을 색인하는 동안 5초마다 다시 묻는다. 최대 2분.
  const pending = note?.index_status === "pending";
  const hash = note?.content_hash ?? null;
  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started >= POLL_LIMIT_MS) {
        clearInterval(timer);
        setStoppedFor(hash);
        return;
      }
      void load().catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [pending, hash, load]);

  const save = useCallback(
    async (baseHash: string, body: string, semester: string): Promise<NoteResult> => {
      const result = await noteResult(
        await fetch(base, {
          method: "PUT",
          headers: json,
          body: JSON.stringify({ base_hash: baseHash, body, semester }),
        }),
        "저장하지 못했습니다.",
      );
      if (result.ok) setNote(result.note);
      return result;
    },
    [base],
  );

  const listVersions = useCallback(async (): Promise<NoteVersionSummary[]> => {
    const res = await fetch(`${base}/versions`);
    if (!res.ok) throw new Error(await errorMessage(res, "기록을 불러오지 못했습니다."));
    return (await res.json()) as NoteVersionSummary[];
  }, [base]);

  const getVersion = useCallback(
    async (id: string): Promise<NoteVersionOut> => {
      const res = await fetch(`${base}/versions/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(await errorMessage(res, "판을 불러오지 못했습니다."));
      return (await res.json()) as NoteVersionOut;
    },
    [base],
  );

  const restore = useCallback(
    async (id: string): Promise<NoteResult> => {
      const result = await noteResult(
        await fetch(`${base}/versions/${encodeURIComponent(id)}/restore`, { method: "POST" }),
        "되돌리지 못했습니다.",
      );
      if (result.ok) setNote(result.note);
      return result;
    },
    [base],
  );

  // Hide ("delete") or bring back an old version; the server returns the new list.
  // 옛 판 숨기기(삭제)·되살리기. 서버가 새 목록을 돌려준다.
  const setHidden = useCallback(
    async (id: string, hidden: boolean): Promise<NoteVersionSummary[]> => {
      const action = hidden ? "hide" : "unhide";
      const res = await fetch(`${base}/versions/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await errorMessage(res, "판을 바꾸지 못했습니다."));
      return (await res.json()) as NoteVersionSummary[];
    },
    [base],
  );

  return {
    note,
    loading,
    error,
    pollStopped: pending && stoppedFor === hash,
    save,
    listVersions,
    getVersion,
    restore,
    setHidden,
  };
}
