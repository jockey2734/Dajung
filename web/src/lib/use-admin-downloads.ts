"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAdminEscalate } from "@/lib/admin-escalate";
import type {
  AdminSharedFile,
  AdminSharedFileList,
  BrowseResult,
  DownloadLog,
  DownloadLogEntry,
} from "@/types/admin";

// 관리 → 공유 파일 and 내려받기 기록, owner and 회장 only (ADR-042, 운하 2026-12-25).
// 관리 → 공유 파일과 내려받기 기록. owner와 회장만 (ADR-042, 운하 2026-12-25).

const LOAD_ERROR = "목록을 불러오지 못했습니다.";
const LOG_ERROR = "기록을 불러오지 못했습니다.";

// The most rows the api sends (api/app/routes/admin_downloads.py MAX_LOG_ROWS); older rows
// stay on the server.
// api가 보내는 최대 줄 수 (api/app/routes/admin_downloads.py MAX_LOG_ROWS). 더 오래된 줄은
// 서버에 남는다.
export const LOG_LIMIT = 500;

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

// The picked files, newest first, with add and remove.
// 골라 둔 파일(최근 것부터)과 더하기·내리기.
export function useAdminSharedFiles() {
  const escalate = useAdminEscalate();
  const [files, setFiles] = useState<AdminSharedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/shared-files");
      if (!res.ok) await escalate(res);
      const data = (await res.json()) as AdminSharedFileList | null;
      setFiles(Array.isArray(data?.files) ? data.files : []);
    } catch (err) {
      setError(messageOf(err, LOAD_ERROR));
    } finally {
      setLoading(false);
    }
  }, [escalate]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const add = useCallback(
    async (path: string, note: string): Promise<AdminSharedFile> => {
      const res = await fetch("/api/admin/shared-files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, note: note.trim() || null }),
      });
      if (!res.ok) await escalate(res);
      const created = (await res.json()) as AdminSharedFile;
      setFiles((prev) => [created, ...prev.filter((file) => file.id !== created.id)]);
      return created;
    },
    [escalate],
  );

  // A file the other admin already took down counts as taken down.
  // 다른 관리자가 이미 내린 파일은 내린 것으로 친다.
  const remove = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/admin/shared-files/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 404) await escalate(res);
      setFiles((prev) => prev.filter((file) => file.id !== id));
    },
    [escalate],
  );

  return { files, loading, error, refresh, add, remove };
}

// One server folder for the picker. Clicking through folders fast never shows an earlier
// folder's late answer.
// 고르기용 서버 폴더 하나. 폴더를 빨리 옮겨 다녀도 앞 폴더의 늦은 답은 보이지 않는다.
export function useBrowse(path: string) {
  const escalate = useAdminEscalate();
  const [result, setResult] = useState<BrowseResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/shared-files/browse?path=${encodeURIComponent(path)}`);
      if (!res.ok) await escalate(res);
      const data = (await res.json()) as BrowseResult;
      if (mine === latest.current) setResult(data);
    } catch (err) {
      if (mine === latest.current) setError(messageOf(err, LOAD_ERROR));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [escalate, path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { result, loading, error, reload: load };
}

// Who downloaded which file and when, newest first.
// 누가 어떤 파일을 언제 받았는지, 최근 것부터.
export function useDownloadLog() {
  const escalate = useAdminEscalate();
  const [entries, setEntries] = useState<DownloadLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/downloads?limit=${LOG_LIMIT}`);
      if (!res.ok) await escalate(res);
      const data = (await res.json()) as DownloadLog | null;
      setEntries(Array.isArray(data?.entries) ? data.entries : []);
    } catch (err) {
      setError(messageOf(err, LOG_ERROR));
    } finally {
      setLoading(false);
    }
  }, [escalate]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { entries, loading, error, refresh };
}
