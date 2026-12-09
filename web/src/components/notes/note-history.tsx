"use client";

import { useState } from "react";
import { NotePreview } from "@/components/notes/note-preview";
import { EmptyState } from "@/components/shell/empty-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatSaved } from "@/lib/use-info";
import type {
  NoteResult,
  NoteVersionKind,
  NoteVersionOut,
  NoteVersionSummary,
} from "@/types/notes";

const KIND_LABELS: Record<NoteVersionKind, string> = {
  save: "저장",
  create: "새 노트",
  restore: "되돌림",
  server_edit: "서버 원본",
};

type Props = {
  canRestore: boolean;
  canHide: boolean;
  canSeeHidden: boolean;
  listVersions: () => Promise<NoteVersionSummary[]>;
  getVersion: (id: string) => Promise<NoteVersionOut>;
  onRestore: (id: string) => Promise<NoteResult>;
  setHidden: (id: string, hidden: boolean) => Promise<NoteVersionSummary[]>;
};

type Pending = { kind: "restore" | "hide"; version: NoteVersionSummary };

// Past versions (ADR-036): anyone on the page looks; owner and president restore and
// delete (hide) old ones; only the owner sees hidden versions and brings them back.
// 지난 판 (ADR-036): 페이지의 누구나 보고, owner·회장은 되돌리기·옛 판 삭제(숨김),
// 숨긴 판을 보고 되살리는 것은 owner만.
export function NoteHistory({
  canRestore,
  canHide,
  canSeeHidden,
  listVersions,
  getVersion,
  onRestore,
  setHidden,
}: Props) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<NoteVersionSummary[]>([]);
  const [viewing, setViewing] = useState<NoteVersionOut | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The newest visible version is the current one; it cannot be hidden.
  // 보이는 판 중 가장 최신이 현재 판이다. 숨길 수 없다.
  const currentId = versions.find((v) => !v.hidden)?.version_id ?? null;

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setMessage(null);
    try {
      setVersions(await listVersions());
      setOpen(true);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "기록을 불러오지 못했습니다.");
    }
  }

  async function view(id: string) {
    try {
      setViewing(await getVersion(id));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "판을 불러오지 못했습니다.");
    }
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await task();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function confirm() {
    if (!pending) return;
    const { kind, version } = pending;
    void run(async () => {
      if (kind === "restore") {
        const result = await onRestore(version.version_id);
        if (!result.ok) throw new Error(result.message);
        setVersions(await listVersions().catch(() => versions));
      } else {
        setVersions(await setHidden(version.version_id, true));
      }
      if (viewing?.version_id === version.version_id) setViewing(null);
      setPending(null);
    });
  }

  function unhide(id: string) {
    void run(async () => setVersions(await setHidden(id, false)));
  }

  // A server version has no web editor; its kind label already says so.
  // 서버 판은 웹 편집자가 없다. 종류 이름이 이미 말해 준다.
  const label = (v: { saved_at: string; saved_by_name: string | null; kind: NoteVersionKind }) =>
    v.kind === "server_edit"
      ? formatSaved(v.saved_at)
      : `${formatSaved(v.saved_at)} · ${v.saved_by_name ?? "알 수 없음"}`;

  return (
    <section className="flex flex-col gap-2">
      <div>
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => void toggle()}>
          기록
        </Button>
      </div>
      {message && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {message}
        </p>
      )}
      {open && versions.length === 0 && !message && (
        <EmptyState
          size="sm"
          title="아직 기록이 없습니다"
          hint="웹에서 저장할 때마다 판이 하나씩 쌓입니다."
        />
      )}
      {open && versions.length > 0 && (
        <ul className="flex flex-col gap-1">
          {versions.map((v) => (
            <li
              key={v.version_id}
              className={`flex flex-wrap items-center gap-2 text-body-sm ${v.hidden ? "opacity-60" : ""}`}
            >
              <span className="text-ink">{label(v)}</span>
              <span className="text-taupe">
                {KIND_LABELS[v.kind]}
                {v.version_id === currentId ? " · 현재 판" : ""}
                {v.hidden ? " · 삭제됨 (owner만 보임)" : ""}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${label(v)} 판 보기`}
                onClick={() => void view(v.version_id)}
              >
                보기
              </Button>
              {canRestore && !v.hidden && v.version_id !== currentId && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${label(v)} 판으로 되돌리기`}
                  onClick={() => setPending({ kind: "restore", version: v })}
                >
                  이 판으로 되돌리기
                </Button>
              )}
              {canHide && !v.hidden && v.version_id !== currentId && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${label(v)} 판 삭제`}
                  className="text-taupe hover:text-semantic-error"
                  onClick={() => setPending({ kind: "hide", version: v })}
                >
                  삭제
                </Button>
              )}
              {canSeeHidden && v.hidden && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${label(v)} 판 되살리기`}
                  disabled={busy}
                  onClick={() => unhide(v.version_id)}
                >
                  되살리기
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {viewing && (
        <div className="flex flex-col gap-2 rounded-lg border border-card-border bg-canvas p-4">
          <p className="text-body-sm-medium text-mocha">
            {label(viewing)} 판{viewing.semester ? ` · 학기 ${viewing.semester}` : ""}
          </p>
          <NotePreview body={viewing.body} label={`${label(viewing)} 판 내용`} />
          <div>
            <Button variant="ghost" size="sm" onClick={() => setViewing(null)}>
              닫기
            </Button>
          </div>
        </div>
      )}
      <Dialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>
              {pending?.kind === "hide" ? "이 판 삭제" : "이 판으로 되돌리기"}
            </DialogTitle>
            <DialogDescription>
              {pending?.kind === "hide"
                ? "기록에서 이 판을 지웁니다. 서버에는 보관되어 owner가 되살릴 수 있습니다."
                : "이 판의 내용으로 새 판을 만듭니다. 저장하지 않은 편집은 사라집니다."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>
              취소
            </Button>
            <Button
              variant={pending?.kind === "hide" ? "destructive" : "default"}
              disabled={busy}
              onClick={confirm}
            >
              {pending?.kind === "hide" ? "삭제" : "되돌리기"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
