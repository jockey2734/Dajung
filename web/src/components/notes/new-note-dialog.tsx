"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createNote, folderLabel, listFolders } from "@/lib/use-note";

// Make a new curated note (ADR-036): pick a folder and a name, then edit it.
// 새 정리 노트 만들기 (ADR-036): 폴더와 이름을 고르고 편집 화면으로 간다.
export function NewNoteDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function openDialog() {
    setMessage(null);
    setName("");
    setOpen(true);
    try {
      const list = await listFolders();
      setFolders(list);
      setFolder((f) => (list.includes(f) ? f : (list[0] ?? "")));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "폴더 목록을 불러오지 못했습니다.");
    }
  }

  async function create() {
    setBusy(true);
    setMessage(null);
    try {
      const title = name.trim();
      const result = await createNote({ folder, name: title, body: `# ${title}\n` });
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      setOpen(false);
      router.push(`/files/notes/${encodeURIComponent(result.note.doc_id)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* Short label on phones (운하 2026-12-15); the name stays "새 노트".
          휴대폰에서는 짧게 (운하 2026-12-15). 이름은 "새 노트" 그대로. */}
      <Button variant="outline" size="sm" className="bg-canvas" aria-label="새 노트" onClick={() => void openDialog()}>
        <Plus className="size-4" />
        <span className="sm:hidden">노트</span>
        <span className="hidden sm:inline">새 노트</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>새 정리 노트</DialogTitle>
            <DialogDescription>
              폴더와 이름을 정하면 편집 화면이 열립니다. 노트는 다정 AI가 답할 때 원자료보다
              먼저 봅니다.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-body-sm-medium text-mocha">
              폴더
              <select
                aria-label="폴더"
                value={folder}
                className="h-9 rounded-md border border-hairline bg-canvas px-2 text-body-sm text-ink"
                onChange={(e) => setFolder(e.target.value)}
              >
                {folders.map((f) => (
                  <option key={f} value={f}>
                    {folderLabel(f)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-body-sm-medium text-mocha">
              이름
              <Input
                aria-label="노트 이름"
                value={name}
                maxLength={40}
                placeholder="예: 백차 우리는 법"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {message && (
              <p role="alert" className="text-body-sm text-semantic-error">
                {message}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button disabled={busy || !folder || !name.trim()} onClick={() => void create()}>
              만들기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
