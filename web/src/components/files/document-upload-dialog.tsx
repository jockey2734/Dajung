"use client";

import { useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { listUploadFolders, uploadDocument } from "@/lib/document-upload";
import type { DocumentUploadOut } from "@/types/admin";

// Mirrors api/app/documents.py ALLOWED_DOCUMENT_EXTENSIONS.
// api/app/documents.py ALLOWED_DOCUMENT_EXTENSIONS를 반영.
const ACCEPT_EXTENSIONS = ".md,.txt,.csv,.pdf,.docx,.xlsx,.pptx";

// Pick a folder and a file, then confirm with 수락/거절 before anything is sent
// (2026-12-10). Staff cannot delete what they upload, so the confirm step says so.
// 폴더와 파일을 고른 뒤, 보내기 전에 수락/거절로 한 번 더 확인한다 (2026-12-10).
// 집행부는 올린 파일을 지울 수 없으니 확인 단계에서 그 사실을 알린다.
export function DocumentUploadDialog({
  canDelete,
  onUploaded,
}: {
  canDelete: boolean;
  onUploaded?: (result: DocumentUploadOut) => void;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"pick" | "confirm" | "done">("pick");
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openDialog() {
    setStep("pick");
    setFolder("");
    setFile(null);
    setError(null);
    setOpen(true);
    try {
      setFolders(await listUploadFolders());
    } catch (e) {
      setFolders([]);
      setError(e instanceof Error ? e.message : "폴더 목록을 불러오지 못했습니다.");
    }
  }

  async function accept() {
    if (!folder || !file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await uploadDocument(folder, file);
      onUploaded?.(result);
      setStep("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "업로드하지 못했습니다.");
      setStep("pick");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* Short label and size on phones (운하 2026-12-15); the name stays "자료 올리기".
          휴대폰에서는 짧고 작게 (운하 2026-12-15). 이름은 "자료 올리기" 그대로. */}
      <Button onClick={openDialog} aria-label="자료 올리기" className="h-8 shrink-0 px-3 sm:h-9 sm:px-4">
        <Upload className="size-4" />
        <span className="sm:hidden">올리기</span>
        <span className="hidden sm:inline">자료 올리기</span>
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="sm:max-w-[425px]">
          {step === "pick" && (
            <>
              <DialogHeader>
                <DialogTitle>자료 올리기</DialogTitle>
                <DialogDescription>
                  올린 자료는 잠시 뒤 다정 AI의 답에 쓰입니다.
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-4 py-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="upload-folder">폴더</Label>
                  <select
                    id="upload-folder"
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="">폴더 선택</option>
                    {folders.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="upload-file">파일</Label>
                  <input
                    id="upload-file"
                    type="file"
                    accept={ACCEPT_EXTENSIONS}
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    className="text-body-sm text-ink file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-sm"
                  />
                </div>
                {error && (
                  <p role="alert" className="text-body-sm text-semantic-error">
                    {error}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>
                  취소
                </Button>
                <Button disabled={!folder || !file} onClick={() => setStep("confirm")}>
                  다음
                </Button>
              </DialogFooter>
            </>
          )}

          {step === "confirm" && file && (
            <>
              <DialogHeader>
                <DialogTitle>파일을 업로드하시겠습니까?</DialogTitle>
                <DialogDescription>
                  {folder}/{file.name}
                </DialogDescription>
              </DialogHeader>
              <p className="text-body-sm text-mocha">
                {canDelete
                  ? "올린 자료는 관리자 → 문서에서 지울 수 있습니다."
                  : "올린 자료는 직접 지울 수 없습니다. 지워야 하면 운영자나 회장에게 말해 주세요."}
              </p>
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
                  거절
                </Button>
                <Button disabled={busy} onClick={accept}>
                  수락
                </Button>
              </DialogFooter>
            </>
          )}

          {step === "done" && (
            <>
              <DialogHeader>
                <DialogTitle>올렸습니다</DialogTitle>
                <DialogDescription>
                  색인이 끝나면 자료 목록과 답에 나타납니다. 몇 분 걸릴 수 있습니다.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button onClick={() => setOpen(false)}>닫기</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
