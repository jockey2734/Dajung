"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  InfoOut,
  InfoSectionIn,
  InfoVersionOut,
  InfoVersionSummary,
  SaveResult,
} from "@/types/info";

// While the newest version is being indexed the page asks again every 5 s, for at most
// 2 minutes (spec §4.4).
// 최신 판을 색인하는 동안 5초마다 다시 묻고, 최대 2분까지 (스펙 §4.4).
export const POLL_MS = 5_000;
export const POLL_LIMIT_MS = 120_000;

export function formatSaved(iso: string): string {
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

async function saveResult(res: Response): Promise<SaveResult> {
  if (!res.ok) {
    return {
      ok: false,
      conflict: res.status === 409,
      message: await errorMessage(res, "저장하지 못했습니다."),
    };
  }
  return { ok: true, info: (await res.json()) as InfoOut };
}

export function useInfo() {
  const [info, setInfo] = useState<InfoOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The version whose polling gave up; compared with the current one when rendering.
  // 묻기를 멈춘 판. 렌더할 때 현재 판과 비교한다.
  const [stoppedFor, setStoppedFor] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/info");
    if (!res.ok) throw new Error(await errorMessage(res, "현재 정보를 불러오지 못했습니다."));
    setInfo((await res.json()) as InfoOut);
  }, []);

  useEffect(() => {
    load()
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "현재 정보를 불러오지 못했습니다."),
      )
      .finally(() => setLoading(false));
  }, [load]);

  const pending = info?.index_status === "pending";
  const versionId = info?.version_id ?? null;
  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started >= POLL_LIMIT_MS) {
        clearInterval(timer);
        setStoppedFor(versionId);
        return;
      }
      void load().catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [pending, versionId, load]);

  const save = useCallback(
    async (baseVersionId: string | null, sections: InfoSectionIn[]): Promise<SaveResult> => {
      const result = await saveResult(
        await fetch("/api/info", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ base_version_id: baseVersionId, sections }),
        }),
      );
      if (result.ok) setInfo(result.info);
      return result;
    },
    [],
  );

  const listVersions = useCallback(async (): Promise<InfoVersionSummary[]> => {
    const res = await fetch("/api/info/versions");
    if (!res.ok) throw new Error(await errorMessage(res, "기록을 불러오지 못했습니다."));
    return (await res.json()) as InfoVersionSummary[];
  }, []);

  const getVersion = useCallback(async (id: string): Promise<InfoVersionOut> => {
    const res = await fetch(`/api/info/versions/${id}`);
    if (!res.ok) throw new Error(await errorMessage(res, "판을 불러오지 못했습니다."));
    return (await res.json()) as InfoVersionOut;
  }, []);

  const restore = useCallback(async (id: string): Promise<SaveResult> => {
    const result = await saveResult(
      await fetch(`/api/info/versions/${id}/restore`, { method: "POST" }),
    );
    if (result.ok) setInfo(result.info);
    return result;
  }, []);

  const removeVersion = useCallback(async (id: string): Promise<string | null> => {
    try {
      const res = await fetch(`/api/info/versions/${id}`, { method: "DELETE" });
      return res.ok ? null : await errorMessage(res, "판을 지우지 못했습니다.");
    } catch {
      return "판을 지우지 못했습니다.";
    }
  }, []);

  return {
    info,
    loading,
    error,
    pollStopped: pending && stoppedFor === versionId,
    save,
    listVersions,
    getVersion,
    restore,
    removeVersion,
  };
}
