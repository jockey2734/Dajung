"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DocumentUploadDialog } from "@/components/files/document-upload-dialog";
import { FilesClient } from "@/components/files/files-client";
import { useAdminDocs } from "@/lib/use-admin-tabs";
import type { FileEntry } from "@/types/files";

const ACTION_ERROR_FALLBACK = "요청을 처리하지 못했습니다.";

// True to what delete does (2026-12-13): out of the index now, the original goes to
// the server's trash folder, and coming back means uploading it again.
// 삭제가 실제로 하는 일 그대로 (2026-12-13): 색인에서 바로 빠지고 원본은 서버 휴지통으로
// 가며, 되살리려면 다시 올려야 한다.
const DELETE_NOTE =
  "삭제하면 다정 AI의 답변 근거에서 바로 빠집니다. 원본은 서버 휴지통으로 옮겨지며, 되살리려면 다시 올려야 합니다.";

interface BulkRun {
  files: FileEntry[];
  done: number;
  failed: FileEntry[];
  running: boolean;
  finished: boolean;
}

export function DocsTab() {
  const { removeDocument } = useAdminDocs();
  // Uploads ingest in the background (202) — the /files list won't show them
  // until indexing finishes, so recent uploads are tracked here as chips.
  // 업로드는 백그라운드 인덱싱(202) — 인덱싱이 끝나기 전엔 /files 목록에 안
  // 보이므로 최근 업로드를 여기서 칩으로 표시한다.
  const [processing, setProcessing] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Bulk delete (운하 2026-12-13): one confirm, then one request at a time so the
  // server's ingest lock is never fought over; failures are listed at the end.
  // 일괄 삭제 (운하 2026-12-13): 확인 한 번, 그다음 하나씩 요청해 서버 색인 잠금을
  // 다투지 않는다. 실패한 것은 끝에 목록으로 보인다.
  const [bulk, setBulk] = useState<BulkRun | null>(null);

  async function runBulk(files: FileEntry[]) {
    const failed: FileEntry[] = [];
    setBulk({ files, done: 0, failed, running: true, finished: false });
    for (const [index, file] of files.entries()) {
      try {
        await removeDocument(file.doc_id);
      } catch {
        failed.push(file);
      }
      setBulk({ files, done: index + 1, failed: [...failed], running: true, finished: false });
    }
    setReloadKey((n) => n + 1);
    if (failed.length === 0) setBulk(null);
    else setBulk({ files, done: files.length, failed, running: false, finished: true });
  }

  // Indexing chips sit right under the toolbar row (2026-12-13).
  // 색인 중 칩은 도구 줄 바로 아래 (2026-12-13).
  const indexing = processing.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-hairline bg-surface p-3">
          <Loader2 className="size-4 animate-spin text-taupe" aria-hidden />
          <span className="text-body-sm text-taupe">인덱싱 처리 중 — 완료 후 목록 새로고침:</span>
          {processing.map((name) => (
            <span
              key={name}
              className="rounded-full border border-hairline bg-canvas px-2 py-0.5 text-caption text-mocha"
            >
              {name}
            </span>
          ))}
        </div>
      );

  const upload = (
    <DocumentUploadDialog
      canDelete
      onUploaded={(result) => setProcessing((prev) => [...prev, `${result.folder}/${result.filename}`])}
    />
  );

  return (
    <div className="flex flex-col gap-3">
      <FilesClient
        embedded
        actions={upload}
        notice={indexing}
        reloadKey={reloadKey}
        onDeleteRequest={(target) => {
          setActionError(null);
          setDeleteTarget(target);
        }}
        onBulkDeleteRequest={(files) =>
          setBulk({ files, done: 0, failed: [], running: false, finished: false })
        }
      />


      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>문서 삭제</DialogTitle>
            <DialogDescription className="break-all font-medium text-ink">
              {deleteTarget?.source_file}
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-lg border border-semantic-error/30 bg-semantic-error-soft p-3 text-body-sm text-semantic-error">
            {DELETE_NOTE}
          </p>
          {actionError && <p className="text-body-sm text-semantic-error">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              취소
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setActionError(null);
                try {
                  await removeDocument(deleteTarget!.doc_id);
                  setDeleteTarget(null);
                  setReloadKey((n) => n + 1);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : ACTION_ERROR_FALLBACK);
                } finally {
                  setBusy(false);
                }
              }}
            >
              삭제
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulk !== null} onOpenChange={(o) => !o && !bulk?.running && setBulk(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>
              {bulk?.finished ? "일부를 삭제하지 못했습니다" : `선택한 자료 ${bulk?.files.length ?? 0}개 삭제`}
            </DialogTitle>
            <DialogDescription>
              {bulk?.finished
                ? "아래 자료는 그대로 남아 있습니다. 나머지는 삭제했습니다."
                : DELETE_NOTE}
            </DialogDescription>
          </DialogHeader>
          <ul
            aria-label={bulk?.finished ? "삭제하지 못한 자료" : "삭제할 자료"}
            className="max-h-56 overflow-y-auto rounded-lg border border-hairline bg-surface px-3 py-2 text-body-sm text-ink"
          >
            {(bulk?.finished ? bulk.failed : (bulk?.files ?? [])).map((file) => (
              <li key={file.doc_id} className="break-all py-0.5">
                {file.source_file}
              </li>
            ))}
          </ul>
          {bulk?.running && (
            <p role="status" className="flex items-center gap-2 text-body-sm text-taupe">
              <Loader2 aria-hidden className="size-4 animate-spin" />
              {bulk.done}/{bulk.files.length} 삭제 중...
            </p>
          )}
          <DialogFooter>
            {bulk?.finished ? (
              <Button onClick={() => setBulk(null)}>닫기</Button>
            ) : (
              <>
                <Button variant="outline" disabled={bulk?.running} onClick={() => setBulk(null)}>
                  취소
                </Button>
                <Button
                  variant="destructive"
                  disabled={bulk?.running}
                  onClick={() => bulk && void runBulk(bulk.files)}
                >
                  {bulk?.files.length ?? 0}개 삭제
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
