"use client";

import { useState } from "react";
import { ArrowLeft, History } from "lucide-react";
import { DiffLines, VersionTabs } from "@/components/shell/version-diff";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { diffLines, hasChanges } from "@/lib/line-diff";
import { asText } from "@/lib/minutes";
import { formatSaved } from "@/lib/use-info";
import { getVersion, listVersions } from "@/lib/use-minutes";
import type { MinutesVersionOut, MinutesVersionSummary } from "@/types/minutes";

type Viewing = { version: MinutesVersionOut; before: MinutesVersionOut | null };

const label = (v: { saved_at: string; saved_by_name: string | null }) =>
  `${formatSaved(v.saved_at)} · ${v.saved_by_name ?? "알 수 없음"}`;

// Who saved what and when (plan §5.8). Saves by one person within ten minutes are one
// version on the api, so typing does not flood this list.
// 누가 언제 무엇을 고쳤는지 (기획안 §5.8). 한 사람이 10분 안에 한 저장은 api가 한 판으로 쳐서
// 적는 동안 목록이 넘치지 않는다.
export function MinutesHistory({ id, beforeOpen }: { id: string; beforeOpen: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<MinutesVersionSummary[] | null>(null);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setOpen(true);
    setVersions(null);
    setViewing(null);
    setError(null);
    try {
      await beforeOpen();
      setVersions(await listVersions(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "수정 기록을 불러오지 못했습니다.");
    }
  }

  async function view(index: number) {
    if (!versions) return;
    setError(null);
    const older = versions[index + 1];
    try {
      const [version, before] = await Promise.all([
        getVersion(id, versions[index].version),
        older ? getVersion(id, older.version) : Promise.resolve(null),
      ]);
      setViewing({ version, before });
    } catch (e) {
      setError(e instanceof Error ? e.message : "그 판을 불러오지 못했습니다.");
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => void show()}>
        <History aria-hidden />
        수정 기록
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>수정 기록</DialogTitle>
            <DialogDescription>
              {viewing ? label(viewing.version) : "누가 언제 고쳤는지 보고, 앞 판과 견줘 볼 수 있어요."}
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-body-sm text-semantic-error">
              {error}
            </p>
          )}
          {versions === null && !error && <p className="text-body-sm text-mocha">불러오는 중…</p>}
          {versions !== null && viewing === null && (
            <ul className="flex flex-col divide-y divide-hairline">
              {versions.map((version, index) => (
                <li key={version.version} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 text-body-sm text-ink">
                    {label(version)}
                    {version.current && <span className="text-mocha"> · 지금 판</span>}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`${label(version)} 판 보기`}
                    className="pointer-coarse:h-11"
                    onClick={() => void view(index)}
                  >
                    보기
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {viewing && (
            <div className="flex flex-col gap-3">
              <Button variant="ghost" size="sm" className="self-start" onClick={() => setViewing(null)}>
                <ArrowLeft aria-hidden />
                목록으로
              </Button>
              <VersionTabs
                changes={viewing.before && <VersionChanges before={viewing.before} after={viewing.version} />}
                content={
                  <p className="text-body-sm break-words whitespace-pre-wrap text-ink">{asText(viewing.version)}</p>
                }
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function VersionChanges({ before, after }: { before: MinutesVersionOut; after: MinutesVersionOut }) {
  const lines = diffLines(asText(before), asText(after));
  return hasChanges(lines) ? (
    <DiffLines lines={lines} />
  ) : (
    <p className="text-body-sm text-mocha">앞 판과 내용이 같아요.</p>
  );
}
