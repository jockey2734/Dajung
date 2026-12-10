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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <DocumentUploadDialog
          canDelete
          onUploaded={(result) =>
            setProcessing((prev) => [...prev, `${result.folder}/${result.filename}`])
          }
        />
      </div>

      {processing.length > 0 && (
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
      )}

      <FilesClient
        embedded
        reloadKey={reloadKey}
        onDeleteRequest={(target) => {
          setActionError(null);
          setDeleteTarget(target);
        }}
      />


      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>문서 삭제 — {deleteTarget?.source_file}</DialogTitle>
            <DialogDescription>
              인덱스에서 제거되고 원본은 휴지통으로 이동합니다.
            </DialogDescription>
          </DialogHeader>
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
    </div>
  );
}
