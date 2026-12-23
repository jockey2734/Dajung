"use client";

import { useState } from "react";
import { ChevronDown, History, Trash2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { MARKDOWN_COMPONENTS, MARKDOWN_PLUGINS } from "@/lib/markdown";
import { EmptyState } from "@/components/shell/empty-state";
import { DiffLines, VersionTabs } from "@/components/shell/version-diff";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { diffSections } from "@/lib/line-diff";
import { formatSaved } from "@/lib/use-info";
import { cn } from "@/lib/utils";
import type { InfoVersionOut, InfoVersionSummary, SaveResult } from "@/types/info";

type Props = {
  canRestore: boolean;
  listVersions: () => Promise<InfoVersionSummary[]>;
  getVersion: (id: string) => Promise<InfoVersionOut>;
  onRestore: (id: string) => Promise<SaveResult>;
  // Resolves to an error message, or null when the version is gone.
  // 오류 문구를 주고, 지웠으면 null.
  onDelete: (id: string) => Promise<string | null>;
};

// Past versions: anyone on the page can look; only owner and president restore, or delete one
// that is not current (ADR-035, delete added by 운하 2026-12-23).
// 지난 판: 페이지의 누구나 보고, 되돌리기와 지난 판 삭제는 owner·회장만 (ADR-035, 삭제는
// 운하 2026-12-23).
export function InfoHistory({ canRestore, listVersions, getVersion, onRestore, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<InfoVersionSummary[]>([]);
  const [viewing, setViewing] = useState<InfoVersionOut | null>(null);
  // The version just below the one being viewed, for 바뀐 점; null for the oldest.
  // 보고 있는 판 바로 아래 판 (바뀐 점용). 가장 오래된 판이면 null.
  const [previous, setPrevious] = useState<InfoVersionOut | null>(null);
  const [target, setTarget] = useState<InfoVersionSummary | null>(null);
  const [deleting, setDeleting] = useState<InfoVersionSummary | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (open) {
      setOpen(false);
      setViewing(null);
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
    const before = versions[versions.findIndex((v) => v.version_id === id) + 1];
    try {
      const [version, prev] = await Promise.all([
        getVersion(id),
        before ? getVersion(before.version_id) : Promise.resolve(null),
      ]);
      setViewing(version);
      setPrevious(prev);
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

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setMessage(null);
    const failed = await onDelete(deleting.version_id);
    setBusy(false);
    setDeleting(null);
    if (failed) {
      setMessage(failed);
      return;
    }
    // An open comparison may show the deleted version, so close it.
    // 열어 둔 비교에 지운 판이 있을 수 있어 닫는다.
    setViewing(null);
    const rest = versions.filter((v) => v.version_id !== deleting.version_id);
    setVersions(await listVersions().catch(() => rest));
  }

  return (
    // A full-width row that folds out into a timeline (운하 2026-12-13); it is the last
    // part of the 정보 sheet, so the sheet gives it its line and corners (운하 improve.md,
    // 2026-12-15).
    // 펼치면 타임라인이 되는 전체 폭 줄 (운하 2026-12-13). 정보 시트의 마지막 칸이라 선과
    // 모서리는 시트가 준다 (운하 improve.md, 2026-12-15).
    <section aria-label="수정 기록" className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => void toggle()}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-body-sm-medium text-mocha transition-colors outline-none hover:bg-primary-soft/40 focus-visible:bg-primary-soft/40 focus-visible:ring-3 focus-visible:ring-primary/20 focus-visible:ring-inset sm:px-6"
      >
        <History aria-hidden className="size-4 text-taupe" />
        <span className="flex-1">수정 기록 보기</span>
        <ChevronDown aria-hidden className={cn("size-4 text-taupe transition-transform", open && "rotate-180")} />
      </button>
      {message && (
        <p role="alert" className="px-4 pb-3 text-body-sm sm:px-6 text-semantic-error">
          {message}
        </p>
      )}
      {open && versions.length === 0 && !message && (
        <div className="border-t border-hairline-soft">
          <EmptyState size="sm" title="아직 기록이 없습니다" hint="저장할 때마다 판이 하나씩 쌓입니다." />
        </div>
      )}
      {open && versions.length > 0 && (
        <ol className="flex flex-col border-t border-hairline-soft px-4 py-3 sm:px-6">
          {versions.map((v, i) => (
            <li key={v.version_id} className="relative flex gap-3 pb-4 last:pb-0">
              {/* Timeline rail and dot; the newest version gets the filled dot.
                  타임라인 줄과 점. 가장 새 판은 채운 점. */}
              {i < versions.length - 1 && (
                <span aria-hidden className="absolute top-3 bottom-0 left-[5px] w-px bg-hairline" />
              )}
              <span
                aria-hidden
                className={cn(
                  "relative mt-1.5 size-[11px] shrink-0 rounded-full border-2",
                  i === 0 ? "border-primary bg-primary" : "border-hairline-strong bg-canvas",
                )}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-col gap-0.5 text-body-sm">
                  <span className="text-ink">
                    #{v.seq} · {formatSaved(v.saved_at)} · {v.saved_by_name ?? "알 수 없음"}
                    {i === 0 && <span className="ml-1.5 text-caption text-primary">지금 판</span>}
                  </span>
                  <span className="text-caption text-taupe">
                    {v.titles.join(", ")}
                    {v.restored_from ? " · 되돌린 판" : ""}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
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
                  {/* The current version has no delete: answers come from it.
                      지금 판은 답변의 바탕이라 삭제가 없다. */}
                  {canRestore && i > 0 && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`판 ${v.seq} 삭제`}
                      className="text-taupe hover:text-semantic-error"
                      onClick={() => setDeleting(v)}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      {viewing && (
        <div
          role="region"
          aria-label={`판 ${viewing.seq} 내용`}
          className="mx-4 mb-4 flex flex-col gap-3 sm:mx-6 rounded-md border border-hairline-soft bg-surface-soft p-4"
        >
          <VersionTabs
            changes={previous ? <SectionChanges before={previous} after={viewing} /> : null}
            content={
              // A section left empty in that version has nothing to show.
              // 그 판에서 비어 있던 섹션은 보여 줄 게 없다.
              <div className="flex flex-col gap-3">
                {viewing.sections.filter((s) => s.body.trim()).map((s) => (
                  <div key={s.title} className="flex flex-col gap-1">
                    <h3 className="text-body-sm font-semibold text-ink">{s.title}</h3>
                    <div className="markdown-content text-body-sm text-ink">
                      <ReactMarkdown remarkPlugins={MARKDOWN_PLUGINS} components={MARKDOWN_COMPONENTS}>{s.body}</ReactMarkdown>
                    </div>
                  </div>
                ))}
              </div>
            }
          />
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
      <Dialog open={deleting !== null} onOpenChange={(o) => !o && !busy && setDeleting(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>지난 판 삭제</DialogTitle>
            <DialogDescription>
              {deleting?.seq}번 판을 기록에서 완전히 지웁니다. 다시 살릴 수 없습니다. 지금 정보는 그대로입니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>
              취소
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void confirmDelete()}>
              {busy ? "삭제 중…" : "삭제"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

// Changed sections only, each under its title; a new or emptied section says so
// (운하 brief, 2026-12-18).
// 바뀐 섹션만 제목 아래에 보인다. 새로 생기거나 비운 섹션은 그렇다고 적는다 (운하 브리프, 2026-12-18).
const SECTION_STATUS = { added: "새 칸", removed: "지운 칸", renamed: "이름 바뀜" } as const;

function SectionChanges({ before, after }: { before: InfoVersionOut; after: InfoVersionOut }) {
  const changes = diffSections(before.sections, after.sections);
  if (changes.length === 0) {
    return <p className="text-body-sm text-taupe">앞 판(#{before.seq})과 내용이 같습니다.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-caption text-taupe">앞 판(#{before.seq})과 비교</p>
      {changes.map((change) => (
        <div key={change.title} data-section-change={change.status} className="flex flex-col gap-1">
          <h3 className="flex items-center gap-2 text-body-sm font-semibold text-ink">
            {change.title}
            {change.status !== "changed" && (
              <span className="rounded-full border border-hairline px-2 py-px text-micro font-normal text-mocha">
                {SECTION_STATUS[change.status]}
              </span>
            )}
          </h3>
          {change.status === "renamed" && (
            <p className="text-body-sm text-mocha">
              &lsquo;{change.from}&rsquo;에서 이름이 바뀌었습니다.
              {change.lines.length === 0 && " 내용은 같습니다."}
            </p>
          )}
          {change.lines.length > 0 && <DiffLines lines={change.lines} />}
        </div>
      ))}
    </div>
  );
}
