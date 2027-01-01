"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { KindToggle } from "@/components/minutes/kind-toggle";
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
import { isIsoDate, todayInSeoul } from "@/lib/minutes";
import { createMinutes } from "@/lib/use-minutes";
import type { MinutesKind } from "@/types/minutes";

// Asks for the date before making the minutes: the date fixes the semester, and the
// semester cannot change afterwards (ADR-048).
// 만들기 전에 날짜를 묻는다. 날짜가 학기를 정하고, 학기는 뒤에 바꿀 수 없다 (ADR-048).
export function NewMinutesDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [kind, setKind] = useState<MinutesKind>("regular");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function show() {
    setDate(todayInSeoul());
    setKind("regular");
    setError(null);
    setBusy(false);
    setOpen(true);
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const made = await createMinutes({ meeting_date: date, kind });
      router.push(`/minutes/${made.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "회의록을 만들지 못했습니다.");
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" className="pointer-coarse:h-11" onClick={show}>
        <Plus aria-hidden />
        회의록 쓰기
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>회의록 쓰기</DialogTitle>
            <DialogDescription>
              날짜로 학기가 정해져요. 나중에 날짜를 고칠 때는 그 학기 안에서만 옮길 수 있어요.
            </DialogDescription>
          </DialogHeader>
          <form
            id="new-minutes"
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label className="flex flex-col gap-1 text-body-sm-medium text-mocha">
              회의 날짜
              <Input type="date" value={date} className="pointer-coarse:h-11" onChange={(e) => setDate(e.target.value)} />
            </label>
            <KindToggle value={kind} onChange={setKind} />
            {error && (
              <p role="alert" className="text-body-sm text-semantic-error">
                {error}
              </p>
            )}
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button type="submit" form="new-minutes" disabled={busy || !isIsoDate(date)}>
              {busy ? "만드는 중…" : "쓰기 시작"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
