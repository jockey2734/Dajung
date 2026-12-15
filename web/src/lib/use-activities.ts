"use client";

import { useCallback, useEffect, useState } from "react";
import type { Activity, ActivityIn, SemestersOut } from "@/types/activities";

const LOAD_ERROR = "활동 기록을 불러오지 못했습니다.";
const SAVE_ERROR = "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";

// The API's own Korean message when it sent one, otherwise a fallback.
// API가 보낸 한국어 문구가 있으면 그것을, 없으면 대신할 문구를.
async function problem(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: unknown } };
    const message = body.error?.message;
    return typeof message === "string" && message ? message : fallback;
  } catch {
    return fallback;
  }
}

// 활동 기록 (ADR-039): one semester's activities plus the semesters to pick from.
// Writes are for 집행부; the API refuses everyone else.
// 활동 기록 (ADR-039): 고른 학기의 활동과 고를 수 있는 학기 목록. 쓰기는 집행부만,
// 나머지는 API가 막는다.
export function useActivities() {
  const [semesters, setSemesters] = useState<SemestersOut | null>(null);
  const [semester, setSemester] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSemesters = useCallback(async () => {
    const res = await fetch("/api/activities/semesters");
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as SemestersOut;
    setSemesters(body);
    return body;
  }, []);

  useEffect(() => {
    let ignore = false;
    loadSemesters()
      .then((body) => {
        if (!ignore) setSemester((prev) => prev ?? body.current);
      })
      .catch(() => {
        if (!ignore) setError(LOAD_ERROR);
      });
    return () => {
      ignore = true;
    };
  }, [loadSemesters]);

  const loadList = useCallback(async (which: string) => {
    const res = await fetch(`/api/activities?semester=${encodeURIComponent(which)}`);
    if (!res.ok) throw new Error(String(res.status));
    return ((await res.json()) as { activities: Activity[] }).activities;
  }, []);

  useEffect(() => {
    if (!semester) return;
    let ignore = false;
    setActivities(null);
    loadList(semester)
      .then((list) => {
        if (!ignore) {
          setActivities(list);
          setError(null);
        }
      })
      .catch(() => {
        if (!ignore) setError(LOAD_ERROR);
      });
    return () => {
      ignore = true;
    };
  }, [semester, loadList]);

  // After a write, show the semester the saved activity belongs to.
  // 쓰고 나면 저장한 활동이 속한 학기를 보여 준다.
  const refresh = useCallback(
    async (which: string) => {
      await loadSemesters().catch(() => undefined);
      if (which === semester) setActivities(await loadList(which));
      else setSemester(which);
    },
    [loadSemesters, loadList, semester],
  );

  const save = useCallback(
    async (body: ActivityIn, id: string | null): Promise<Activity> => {
      const res = await fetch(id ? `/api/activities/${id}` : "/api/activities", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await problem(res, SAVE_ERROR));
      const saved = ((await res.json()) as { activity: Activity }).activity;
      await refresh(saved.semester).catch(() => undefined);
      return saved;
    },
    [refresh],
  );

  const remove = useCallback(
    async (activity: Activity) => {
      const res = await fetch(`/api/activities/${activity.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await problem(res, "지우지 못했습니다. 잠시 뒤 다시 시도해 주세요."));
      await refresh(activity.semester).catch(() => undefined);
    },
    [refresh],
  );

  return {
    semesters,
    semester,
    setSemester,
    activities,
    error,
    loading: activities === null && error === null,
    save,
    remove,
  };
}
