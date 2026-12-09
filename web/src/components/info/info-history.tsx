"use client";

import { useState } from "react";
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
import type { InfoVersionOut, InfoVersionSummary, SaveResult } from "@/types/info";

type Props = {
  canRestore: boolean;
  listVersions: () => Promise<InfoVersionSummary[]>;
  getVersion: (id: string) => Promise<InfoVersionOut>;
  onRestore: (id: string) => Promise<SaveResult>;
};

// Past versions: anyone on the page can look; only owner and president restore (ADR-035).
// 지난 판: 페이지의 누구나 보고, 되돌리기는 owner·회장만 (ADR-035).
export function InfoHistory({ canRestore, listVersions, getVersion, onRestore }: Props) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<InfoVersionSummary[]>([]);
  const [viewing, setViewing] = useState<InfoVersionOut | null>(null);
  const [target, setTarget] = useState<InfoVersionSummary | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function confirmRestore() {
    if (!target) return;
    setBusy(true);
    const result = await onRestore(target.version_id);
    setBusy(false);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setTarget(null);
    setViewing(null);
    setVersions(await listVersions().catch(() => versions));
  }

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
        <EmptyState size="sm" title="아직 기록이 없습니다" hint="저장할 때마다 판이 하나씩 쌓입니다." />
      )}
      {open && versions.length > 0 && (
        <ul className="flex flex-col gap-1">
          {versions.map((v) => (
            <li key={v.version_id} className="flex flex-wrap items-center gap-2 text-body-sm">
              <span className="text-ink">
                #{v.seq} · {formatSaved(v.saved_at)} · {v.saved_by_name ?? "알 수 없음"}
              </span>
              <span className="text-taupe">
                {v.titles.join(", ")}
                {v.restored_from ? " · 되돌린 판" : ""}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`판 ${v.seq} 보기`}
                onClick={() => void view(v.version_id)}
              >
                보기
              </Button>
              {canRestore && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`판 ${v.seq} 되돌리기`}
                  onClick={() => setTarget(v)}
                >
                  이 판으로 되돌리기
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {viewing && (
        <div
          role="region"
          aria-label={`판 ${viewing.seq} 내용`}
          className="flex flex-col gap-3 rounded-lg border border-card-border bg-canvas p-4"
        >
          {viewing.sections.map((s) => (
            <div key={s.title} className="flex flex-col gap-1">
              <h3 className="text-body-sm font-semibold text-ink">{s.title}</h3>
              <p className="whitespace-pre-wrap text-body-sm text-ink">{s.body}</p>
            </div>
          ))}
          <div>
            <Button variant="ghost" size="sm" onClick={() => setViewing(null)}>
              닫기
            </Button>
          </div>
        </div>
      )}
      <Dialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>이 판으로 되돌리기</DialogTitle>
            <DialogDescription>
              판 {target?.seq}의 내용으로 새 판을 만듭니다. 저장하지 않은 편집은 사라집니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              취소
            </Button>
            <Button disabled={busy} onClick={() => void confirmRestore()}>
              되돌리기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
