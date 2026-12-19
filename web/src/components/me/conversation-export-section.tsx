"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

import { flashToast } from "@/components/shell/toast-provider";
import { Button } from "@/components/ui/button";
import { downloadSessionsMarkdown } from "@/lib/export-sessions";
import { formatRelativeTime } from "@/lib/relative-time";

interface ExportSession {
  id: string;
  title: string;
  lastMessageAt: string | null;
  messageCount: number;
}

interface SessionListApiResponse {
  sessions: Array<{
    id: string;
    title: string;
    last_message_at: string | null;
    message_count: number;
  }>;
  remaining: number | null;
}

// Personal-page section: pick conversations (or select all / clear all) and
// download them as one Markdown file (운하 결정 2026-12-19). Read-only until the
// export request; nothing is saved on the server.
// 개인 페이지 칸: 대화를 고르거나(전체 선택·전체 해제) 한 Markdown 파일로 내려받는다
// (운하 결정 2026-12-19). 내보내기 요청까지 읽기만 하고 서버에 저장하지 않는다.
export function ConversationExportSection() {
  const [sessions, setSessions] = useState<ExportSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/sessions");
        if (!res.ok) throw new Error("load failed");
        const body = (await res.json()) as SessionListApiResponse;
        if (!cancelled) {
          setSessions(
            (body.sessions ?? []).map((session) => ({
              id: session.id,
              title: session.title,
              lastMessageAt: session.last_message_at,
              messageCount: session.message_count,
            })),
          );
        }
      } catch {
        if (!cancelled) setError("대화 목록을 불러오지 못했습니다.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const ids = sessions?.map((session) => session.id) ?? [];
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function exportSelected() {
    if (selected.size === 0 || busy) return;
    setBusy(true);
    try {
      await downloadSessionsMarkdown(ids.filter((id) => selected.has(id)));
    } catch {
      flashToast("내보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="me-export" className="flex flex-col gap-3 px-4 py-5 sm:px-6">
      <div className="flex flex-col gap-1">
        <h2 id="me-export" className="text-heading-4 font-semibold text-ink">
          내 대화 내보내기
        </h2>
        <p className="text-body-sm text-taupe">
          내 대화를 골라 Markdown 파일 하나로 내려받습니다. 근거는 번호만 남고 자료 이름은 들어가지 않습니다.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {error}
        </p>
      )}
      {sessions === null && !error && <p className="text-body-sm text-taupe">불러오는 중…</p>}
      {sessions && sessions.length === 0 && (
        <p className="text-body-sm text-taupe">내보낼 대화가 없습니다.</p>
      )}
      {sessions && sessions.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setSelected(new Set(ids))} disabled={allSelected}>
              전체 선택
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
              전체 해제
            </Button>
            <span aria-live="polite" className="text-caption text-taupe tabular-nums">
              {selected.size}개 선택됨
            </span>
          </div>
          <ul
            aria-label="내 대화 목록"
            className="flex flex-col divide-y divide-hairline-soft rounded-xl border border-hairline bg-canvas/60"
          >
            {sessions.map((session) => (
              <li key={session.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={selected.has(session.id)}
                    onChange={() => toggle(session.id)}
                    aria-label={session.title}
                    className="size-4 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 flex-1 truncate text-body text-ink">{session.title}</span>
                  <span className="shrink-0 text-caption text-taupe tabular-nums">{session.messageCount}개</span>
                  {session.lastMessageAt && (
                    <span className="hidden shrink-0 text-caption text-taupe sm:inline">
                      {formatRelativeTime(session.lastMessageAt)}
                    </span>
                  )}
                </label>
              </li>
            ))}
          </ul>
          <div>
            <Button
              type="button"
              onClick={() => void exportSelected()}
              disabled={selected.size === 0 || busy}
              className="h-10"
            >
              <Download aria-hidden className="size-4" />
              {busy ? "내보내는 중…" : "선택한 대화 내보내기"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
