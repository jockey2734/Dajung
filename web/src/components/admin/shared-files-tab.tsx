"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SharedFilesPicker, TagChips } from "@/components/admin/shared-files-picker";
import { FormatIcon } from "@/components/files/file-bits";
import { SharedThumb } from "@/components/files/shared-files-shelf";
import { flashToast } from "@/components/shell/toast-provider";
import { folderOf, kstShortDay, shownTags } from "@/lib/downloads-view";
import { extLabel, fileFormat, formatBytes } from "@/lib/files-view";
import { useAdminSharedFiles } from "@/lib/use-admin-downloads";
import type { AdminSharedFile, BrowseFile } from "@/types/admin";

const ACTION_ERROR_FALLBACK = "요청을 처리하지 못했습니다.";
// Mirrors api/app/schemas/downloads.py SharedFileCreate.note.
// api/app/schemas/downloads.py SharedFileCreate.note와 같다.
const NOTE_MAX = 200;

// 관리 → 공유 파일 (ADR-042, 운하 2026-12-25): the owner and 회장 pick server files that 집행부
// download from the top of 자료. The list on top reads exactly like 집행부's shelf (picture,
// name, "note · format · size"), so what you pick is what they see.
// 관리 → 공유 파일 (ADR-042, 운하 2026-12-25): owner와 회장이 서버 파일을 골라 두면 집행부가
// 자료 맨 위에서 내려받는다. 위 목록은 집행부의 칸과 똑같이 읽힌다(그림, 이름,
// "메모 · 형식 · 크기"). 고른 그대로 보인다.
export function SharedFilesTab() {
  const { files, loading, error, refresh, add, remove } = useAdminSharedFiles();
  const [folder, setFolder] = useState("");
  const [addTarget, setAddTarget] = useState<BrowseFile | null>(null);
  const [note, setNote] = useState("");
  const [removeTarget, setRemoveTarget] = useState<AdminSharedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // The picker trusts this list once it loaded; before that, the folder's own answer.
  // 이 목록을 불러온 뒤에는 고르기 화면이 이 목록을 따르고, 그 전에는 폴더 답을 따른다.
  const listReady = !loading && error === null;
  const sharedPaths = useMemo(() => new Set(files.map((file) => file.path)), [files]);
  const isShared = (file: BrowseFile) =>
    listReady ? sharedPaths.has(file.path) : file.shared_id !== null;

  function openAdd(file: BrowseFile) {
    setActionError(null);
    setNote("");
    setAddTarget(file);
  }

  function openRemove(file: AdminSharedFile) {
    setActionError(null);
    setRemoveTarget(file);
  }

  async function confirmAdd(event: FormEvent) {
    event.preventDefault();
    if (!addTarget || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await add(addTarget.path, note);
      setAddTarget(null);
      flashToast("공유 파일에 올렸습니다.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
      // The other admin may have shared it meanwhile: show the real list.
      // 그사이 다른 관리자가 공유했을 수 있다: 실제 목록을 다시 보인다.
      void refresh();
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!removeTarget || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await remove(removeTarget.id);
      setRemoveTarget(null);
      flashToast("공유를 멈췄습니다.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-body-sm text-mocha">
        고른 파일은 집행부 이상이 자료 맨 위 &lsquo;공유 파일&rsquo;에서 바로 내려받습니다.
      </p>

      <section aria-labelledby="shared-now-title" className="flex flex-col gap-2">
        <h2 id="shared-now-title" className="flex items-baseline gap-2 text-body font-semibold text-ink">
          지금 공유 중
          {files.length > 0 && <span className="text-caption font-normal text-taupe tabular-nums">{files.length}개</span>}
        </h2>
        {loading && files.length === 0 ? (
          <p role="status" className="rounded-xl border border-hairline bg-canvas p-6 text-center text-body-sm text-taupe">
            불러오는 중…
          </p>
        ) : error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-semantic-error/20 bg-semantic-error-soft p-3 text-body-sm text-semantic-error"
          >
            <span className="min-w-0 flex-1">{error}</span>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              다시 시도
            </Button>
          </div>
        ) : files.length === 0 ? (
          <p className="rounded-xl border border-hairline bg-canvas p-6 text-center text-body-sm text-taupe">
            아직 공유한 파일이 없습니다. 아래 서버 폴더에서 골라 주세요. 하나도 없으면 자료
            화면에 &lsquo;공유 파일&rsquo; 칸이 보이지 않습니다.
          </p>
        ) : (
          <ul data-shared-list className="flex flex-col overflow-hidden rounded-xl border border-card-border bg-canvas">
            {files.map((file) => (
              <SharedRow key={file.id} file={file} onRemove={openRemove} />
            ))}
          </ul>
        )}
      </section>

      <SharedFilesPicker folder={folder} onFolder={setFolder} isShared={isShared} onPick={openAdd} />

      <Dialog
        open={addTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setAddTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <form onSubmit={confirmAdd} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>공유하기</DialogTitle>
              <DialogDescription>
                집행부 이상이 자료 맨 위 &lsquo;공유 파일&rsquo;에서 이 파일을 내려받을 수 있게 됩니다.
              </DialogDescription>
            </DialogHeader>
            {addTarget && (
              <div className="flex items-start gap-3 rounded-lg border border-card-border bg-surface p-3">
                <FormatIcon name={addTarget.name} />
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-body-sm font-medium wrap-anywhere text-ink">{addTarget.name}</span>
                  <span className="text-caption wrap-anywhere text-taupe">{addTarget.path}</span>
                  <TagChips tags={shownTags(addTarget.tags)} />
                </div>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="shared-note">메모 (선택)</Label>
              <Input
                id="shared-note"
                name="note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={NOTE_MAX}
                placeholder="예: 지금 로고"
                autoComplete="off"
              />
              <p className="text-caption text-taupe">자료 화면에서 파일 이름 아래에 함께 보입니다.</p>
            </div>
            {actionError && (
              <p role="alert" className="text-body-sm text-semantic-error">
                {actionError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setAddTarget(null)}>
                취소
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "공유하는 중…" : "공유하기"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setRemoveTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>공유 멈추기</DialogTitle>
            <DialogDescription>
              자료의 &lsquo;공유 파일&rsquo;에서 이 파일을 내립니다. 서버의 파일과 내려받기 기록은 그대로
              남습니다. 다시 고르면 또 공유할 수 있지만 메모는 새로 적어야 합니다.
            </DialogDescription>
          </DialogHeader>
          {removeTarget && (
            <p className="rounded-lg border border-card-border bg-surface p-3 text-body-sm font-medium wrap-anywhere text-ink">
              {removeTarget.name}
            </p>
          )}
          {actionError && (
            <p role="alert" className="text-body-sm text-semantic-error">
              {actionError}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setRemoveTarget(null)}>
              취소
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void confirmRemove()}>
              {busy ? "멈추는 중…" : "공유 멈추기"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Text wraps like the rest of the app: Korean between words (body keep-all), and a long file
// name or path breaks only where it must (wrap-anywhere), never "12월 2 / 5일".
// 글은 앱의 다른 곳처럼 줄을 바꾼다: 한글은 단어 사이에서(body keep-all), 긴 파일 이름·경로는
// 꼭 필요한 곳에서만 끊는다(wrap-anywhere). "12월 2 / 5일"처럼 끊지 않는다.
function SharedRow({ file, onRemove }: { file: AdminSharedFile; onRemove: (file: AdminSharedFile) => void }) {
  // Same meta line as 집행부's shelf card.
  // 집행부 칸의 카드와 같은 설명 줄.
  const meta = [file.note, extLabel(file.name), file.size !== null ? formatBytes(file.size) : null]
    .filter(Boolean)
    .join(" · ");
  // The date never splits across lines ("12월 / 25일").
  // 날짜는 두 줄로 갈라지지 않는다 ("12월 / 25일").
  const shared = kstShortDay(file.created_at).replace(/ /g, "\u00a0");
  const origin = [folderOf(file.path) || "맨 위 폴더", file.added_by, shared]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex items-start gap-3 border-b border-hairline-soft px-4 py-3 last:border-b-0">
      <SharedThumb id={file.id} name={file.name} show={file.available && fileFormat(file.name) === "image"} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-body-sm font-medium wrap-anywhere text-ink">{file.name}</span>
          {!file.available && (
            <span className="inline-flex h-5 items-center rounded-full bg-semantic-error-soft px-2 text-caption-bold whitespace-nowrap text-semantic-error">
              파일 없음
            </span>
          )}
        </span>
        <span className="text-caption wrap-anywhere text-mocha tabular-nums">{meta}</span>
        <span className="text-caption wrap-anywhere text-taupe">{origin}</span>
        {!file.available && (
          <span className="text-caption text-semantic-error">
            서버에서 이 파일을 찾지 못해 집행부에게 보이지 않습니다. 공유를 멈추거나 같은 자리에 파일을 다시
            두세요.
          </span>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        aria-label={`${file.name} 공유 멈추기`}
        onClick={() => onRemove(file)}
        className="h-7 shrink-0 rounded-full border-semantic-error/30 px-3 text-caption text-semantic-error hover:bg-semantic-error-soft hover:text-semantic-error"
      >
        공유 멈추기
      </Button>
    </li>
  );
}
