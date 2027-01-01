"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ScrollText, Trash2 } from "lucide-react";
import { Segments } from "@/components/minutes/kind-toggle";
import { FinalBar } from "@/components/minutes/final-bar";
import { EvidenceChip } from "@/components/minutes/evidence-chip";
import { MinutesCard } from "@/components/minutes/minutes-card";
import { MinutesHistory } from "@/components/minutes/minutes-history";
import { SettingsCard } from "@/components/minutes/settings-card";
import { SourceCard } from "@/components/minutes/source-card";
import { StatusBadge } from "@/components/minutes/status-badge";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { canAccessAdmin } from "@/lib/admin-access";
import { type MemoLine, evidenceLines, memoLines, toBody } from "@/lib/minutes";
import { useRole } from "@/lib/role-context";
import { type SaveState, deleteMinutes, getRoster, useMinutes } from "@/lib/use-minutes";
import { cn } from "@/lib/utils";
import type { RosterMember } from "@/types/minutes";

type PhoneTab = "minutes" | "source" | "settings";
const PHONE_TABS: [PhoneTab, string][] = [
  ["minutes", "회의록"],
  ["source", "원문"],
  ["settings", "설정"],
];

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

function saveText(save: SaveState, savedAt: string): string {
  if (save.kind === "saved") return `저장됨 ${clock(savedAt)}`;
  if (save.kind === "waiting" || save.kind === "saving") return "저장 중…";
  return "저장되지 않음";
}

/**
 * One meeting (plan §5.3): settings on top, the minutes left and the source right from
 * 1024px; on smaller screens one of the three at a time.
 *
 * 회의 한 건 (기획안 §5.3): 1024px부터 위에 설정, 왼쪽 회의록, 오른쪽 원문. 더 좁으면 셋
 * 가운데 하나씩.
 */
export function MinutesEditor({ id }: { id: string }) {
  const {
    doc,
    draft,
    memo,
    save,
    loadError,
    edit,
    setMemo,
    flush,
    reload,
    drafting,
    draftError,
    startDraft,
    finalizing,
    finalError,
    finalize,
  } = useMinutes(id);
  const [shown, setShown] = useState<MemoLine[]>([]);
  const [asking, setAsking] = useState(false);
  const lines = useMemo(() => memoLines(memo), [memo]);
  const [roster, setRoster] = useState<RosterMember[] | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [tab, setTab] = useState<PhoneTab>("minutes");
  const role = useRole();

  const semester = doc?.semester;
  useEffect(() => {
    if (!semester) return;
    getRoster(semester)
      .then((out) => setRoster(out.members))
      .catch((e: unknown) =>
        setRosterError(e instanceof Error ? e.message : "집행부 명단을 불러오지 못했습니다."),
      );
  }, [semester]);

  if (!doc || !draft) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-3 p-4 sm:p-6">
        {loadError ? (
          <p role="alert" className="text-body-sm text-semantic-error">
            {loadError}
          </p>
        ) : (
          <p className="text-body-sm text-mocha">불러오는 중…</p>
        )}
        <BackLink />
      </div>
    );
  }

  const written = Object.values(toBody(draft.body)).some((rows) => rows.length > 0);

  function writeDraft() {
    setAsking(false);
    setTab("minutes");
    void startDraft();
  }

  // Whole class names, or Tailwind never sees them.
  // 클래스 이름은 통째로 적는다. 아니면 Tailwind가 찾지 못한다.
  const block = (own: PhoneTab) => (tab === own ? "block" : "hidden lg:block");
  const flex = (own: PhoneTab) => (tab === own ? "flex" : "hidden lg:flex");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 p-3 sm:gap-4 sm:p-6">
      <PageHeader
        icon={ScrollText}
        title={doc.title}
        keepDetails
        action={
          <>
            <BackLink />
            <MinutesHistory id={id} beforeOpen={flush} />
            {role !== null && canAccessAdmin(role) && <DeleteButton id={id} title={doc.title} beforeDelete={flush} />}
          </>
        }
      >
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <StatusBadge status={doc.status} />
          <span role="status" className="tabular-nums">
            {saveText(save, doc.saved_at)}
          </span>
          <span aria-hidden>·</span>
          <span>{doc.semester}학기</span>
        </p>
      </PageHeader>

      {(save.kind === "failed" || save.kind === "conflict") && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg bg-semantic-error-soft px-4 py-3 text-body-sm text-ink"
        >
          <p className="min-w-0 flex-1 basis-64">
            {save.message}
            {save.kind === "conflict" &&
              " 새로 불러오면 이 화면에서 아직 저장되지 않은 글은 사라지니, 필요하면 먼저 복사해 두세요."}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="pointer-coarse:h-11"
            onClick={() => void (save.kind === "conflict" ? reload() : flush())}
          >
            {save.kind === "conflict" ? "새로 불러오기" : "다시 저장"}
          </Button>
        </div>
      )}

      {drafting && (
        <p role="status" className="rounded-lg bg-primary-soft px-4 py-3 text-body-sm text-ink">
          메모를 읽고 회의록 초안을 쓰고 있어요. 몇 분 걸릴 수 있고, 이 화면을 나가도 계속 써요. 끝날 때까지
          회의록과 설정은 고칠 수 없어요.
        </p>
      )}
      {draftError && (
        <p role="alert" className="rounded-lg bg-semantic-error-soft px-4 py-3 text-body-sm text-ink">
          {draftError}
        </p>
      )}

      <FinalBar
        doc={doc}
        busy={finalizing}
        disabled={drafting || !written || save.kind === "conflict"}
        error={finalError}
        onFinalize={() => void finalize()}
      />

      <Segments label="볼 곳" options={PHONE_TABS} value={tab} onChange={setTab} className="flex lg:hidden" />

      {/* An edit here would make the server drop the draft, so both wait for it.
          여기서 고치면 서버가 초안을 버리므로 둘 다 끝날 때까지 기다린다. */}
      <div inert={drafting} className={cn("contents", drafting && "*:opacity-60")}>
        <SettingsCard
          draft={draft}
          semester={doc.semester}
          roster={roster}
          rosterError={rosterError}
          edit={edit}
          className={flex("settings")}
        />
      </div>
      <div
        className={cn(
          "grid grid-cols-1 items-start gap-4",
          doc.can_see_source && "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]",
        )}
      >
        <div inert={drafting} className={cn("min-w-0", block("minutes"), drafting && "opacity-60")}>
          <MinutesCard
            draft={draft}
            edit={edit}
            evidence={(row, name) =>
              doc.can_see_source && (
                <EvidenceChip
                  row={row}
                  name={name}
                  lines={evidenceLines(row.evidence, lines)}
                  onShow={(found) => {
                    setTab("source");
                    setShown([...found]);
                  }}
                />
              )
            }
          />
        </div>
        <SourceCard
          canSee={doc.can_see_source}
          semester={doc.semester}
          memo={memo}
          onChange={setMemo}
          shown={shown}
          drafting={drafting}
          onDraft={() => (written ? setAsking(true) : writeDraft())}
          className={flex("source")}
        />
      </div>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>지금 회의록을 새 초안으로 바꿀까요?</DialogTitle>
            <DialogDescription>
              회의내용, 할 일, 그 외가 바뀌어요. 지금 것은 수정 기록에 남아요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsking(false)}>
              취소
            </Button>
            <Button onClick={writeDraft}>새 초안 쓰기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BackLink() {
  return (
    <Button variant="ghost" size="sm" asChild className="pointer-coarse:h-11">
      <Link href="/minutes">
        <ArrowLeft aria-hidden />
        회의록 목록
      </Link>
    </Button>
  );
}

// 운영자 and 회장 only, as the api enforces; the folder stays on the archive disk.
// 운영자와 회장만 (api가 막는다). 폴더는 아카이브 디스크에 남는다.
function DeleteButton({
  id,
  title,
  beforeDelete,
}: {
  id: string;
  title: string;
  beforeDelete: () => Promise<void>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await beforeDelete();
      await deleteMinutes(id);
      router.push("/minutes");
    } catch (e) {
      setError(e instanceof Error ? e.message : "회의록을 지우지 못했습니다.");
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="회의록 지우기"
        title="회의록 지우기"
        className="text-mocha hover:text-semantic-error pointer-coarse:size-11"
        onClick={() => setOpen(true)}
      >
        <Trash2 aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>회의록을 지울까요?</DialogTitle>
            <DialogDescription>
              ‘{title}’이 목록과 다정 AI의 답에서 사라져요. 화면에서는 되돌릴 수 없고, 서버의 보관 폴더에는 남아요.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-body-sm text-semantic-error">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
              지우기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
