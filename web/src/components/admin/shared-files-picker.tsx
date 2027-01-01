"use client";

import { useState } from "react";
import { Check, ChevronRight, Folder, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { childPath, crumbs, matchesName, shownTags, type ShownTag } from "@/lib/downloads-view";
import { PictureThumb } from "@/components/files/shared-files-shelf";
import { extLabel, fileFormat, formatBytes, pickerThumbUrl } from "@/lib/files-view";
import { useBrowse } from "@/lib/use-admin-downloads";
import { cn } from "@/lib/utils";
import type { BrowseFile } from "@/types/admin";

// The file list's tags as quiet labels; personal data in amber. Labels, not buttons: they
// inform; the api decides who may share a personal-data file (ADR-042, 운하 2027-01-01).
// 파일 목록 태그를 조용한 라벨로. 개인정보만 호박색. 버튼이 아니라 라벨이다: 알려 줄
// 뿐이고, 개인정보 파일을 누가 공유할지는 api가 정한다 (ADR-042, 운하 2027-01-01).
export function TagChips({ tags }: { tags: ShownTag[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {tags.map((tag) => (
        <span
          key={tag.raw}
          title={tag.raw}
          data-tag={tag.raw}
          className={cn(
            "inline-flex h-5 items-center rounded-full px-2 text-caption whitespace-nowrap",
            tag.attention ? "bg-chip-amber text-chip-amber-ink" : "border border-hairline bg-surface text-taupe",
          )}
        >
          {tag.label}
        </span>
      ))}
    </span>
  );
}

// One server folder at a time, like a file manager: a path you can click back along, the
// subfolders, then the files with the file list's category and tags.
// 파일 탐색기처럼 서버 폴더를 하나씩: 눌러서 되돌아갈 수 있는 경로, 하위 폴더, 그다음 파일
// (파일 목록의 분류·태그와 함께).
export function SharedFilesPicker({
  folder,
  onFolder,
  isShared,
  onPick,
}: {
  folder: string;
  onFolder: (path: string) => void;
  isShared: (file: BrowseFile) => boolean;
  onPick: (file: BrowseFile) => void;
}) {
  const { result, loading, error, reload } = useBrowse(folder);
  const [query, setQuery] = useState("");
  // Rows from another folder would open the wrong child, so they are never shown.
  // 다른 폴더의 줄은 엉뚱한 하위 폴더를 열게 되므로 보이지 않는다.
  const current = result !== null && result.path === folder && !loading ? result : null;
  const parts = crumbs(folder);

  function open(path: string) {
    setQuery("");
    onFolder(path);
  }

  const folders = current ? current.folders.filter((name) => matchesName(name, query)) : [];
  const files = current ? current.files.filter((file) => matchesName(file.name, query)) : [];
  const empty = current !== null && current.folders.length === 0 && current.files.length === 0;

  return (
    <section aria-labelledby="shared-picker-title" className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h2 id="shared-picker-title" className="text-body font-semibold text-ink">
          서버 폴더에서 고르기
        </h2>
        <p className="text-caption text-taupe">
          파일 목록에 적힌 분류와 표시를 함께 보여 줍니다. 개인정보가 든 파일은 회장만 공유할 수 있습니다.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="폴더 위치" className="min-w-0">
          <ol className="flex flex-wrap items-center gap-0.5 text-body-sm">
            {parts.map((crumb, index) => {
              const last = index === parts.length - 1;
              return (
                <li key={crumb.path || "/"} className="flex min-w-0 items-center gap-0.5">
                  {index > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-taupe" />}
                  {last ? (
                    <span aria-current="location" className="px-1 font-medium wrap-anywhere text-ink">
                      {crumb.label}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => open(crumb.path)}
                      className="rounded-md px-1 wrap-anywhere text-mocha underline-offset-4 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {crumb.label}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="relative w-full sm:w-56">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-taupe"
          />
          <Input
            type="search"
            name="folder-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="이 폴더에서 이름으로 찾기"
            placeholder="이 폴더에서 찾기…"
            autoComplete="off"
            spellCheck={false}
            className="pl-8"
          />
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-semantic-error/20 bg-semantic-error-soft p-3 text-body-sm text-semantic-error"
        >
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" onClick={() => void reload()}>
            다시 시도
          </Button>
          {folder !== "" && (
            <Button variant="outline" size="sm" onClick={() => open("")}>
              처음 폴더로
            </Button>
          )}
        </div>
      ) : current === null ? (
        <p role="status" className="rounded-xl border border-hairline bg-canvas p-6 text-center text-body-sm text-taupe">
          폴더를 여는 중…
        </p>
      ) : empty ? (
        <p className="rounded-xl border border-hairline bg-canvas p-6 text-center text-body-sm text-taupe">
          이 폴더에는 공유할 수 있는 파일이 없습니다.
        </p>
      ) : folders.length === 0 && files.length === 0 ? (
        <p className="rounded-xl border border-hairline bg-canvas p-6 text-center text-body-sm text-taupe">
          이 폴더에는 찾는 이름이 없습니다.
        </p>
      ) : (
        <ul data-picker-list className="flex flex-col overflow-hidden rounded-xl border border-card-border bg-canvas">
          {folders.map((name) => (
            <li key={`folder:${name}`} className="border-b border-hairline-soft last:border-b-0">
              <button
                type="button"
                onClick={() => open(childPath(folder, name))}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-body-sm text-ink transition-colors hover:bg-surface/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <Folder aria-hidden className="size-4 shrink-0 text-mocha" />
                <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-taupe" />
              </button>
            </li>
          ))}
          {files.map((file) => (
            <PickerFileRow key={file.path} file={file} shared={isShared(file)} onPick={onPick} />
          ))}
        </ul>
      )}
    </section>
  );
}

// Pictures show themselves, since names like "image (3).png" say nothing (운하 2027-01-01).
// One the viewer may not share keeps its icon; the api refuses that picture too.
// 그림은 그림으로 보인다. "image (3).png" 같은 이름으로는 알 수 없다 (운하 2027-01-01).
// 보는 사람이 공유할 수 없는 것은 아이콘으로 두고, api도 그 그림을 주지 않는다.
export function PickerThumb({ file }: { file: BrowseFile }) {
  const shown = fileFormat(file.name) === "image" && file.can_share !== false;
  return <PictureThumb src={shown ? pickerThumbUrl(file.path) : null} name={file.name} />;
}

function PickerFileRow({
  file,
  shared,
  onPick,
}: {
  file: BrowseFile;
  shared: boolean;
  onPick: (file: BrowseFile) => void;
}) {
  const meta = [extLabel(file.name), formatBytes(file.size), file.category].filter(Boolean).join(" · ");
  return (
    <li className="flex items-center gap-3 border-b border-hairline-soft px-4 py-2.5 last:border-b-0">
      <PickerThumb file={file} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-body-sm wrap-anywhere text-ink">{file.name}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-caption text-mocha tabular-nums">{meta}</span>
          <TagChips tags={shownTags(file.tags)} />
        </span>
      </div>
      {shared ? (
        <span className="inline-flex h-7 shrink-0 items-center gap-1 px-1 text-caption-bold whitespace-nowrap text-tea-green">
          <Check aria-hidden className="size-3.5" />
          공유 중
        </span>
      ) : file.can_share === false ? (
        <span className="shrink-0 px-1 text-caption whitespace-nowrap text-taupe">회장만 공유</span>
      ) : (
        <Button
          variant="outline"
          size="sm"
          aria-label={`${file.name} 공유하기`}
          onClick={() => onPick(file)}
          className="h-7 shrink-0 rounded-full px-3 text-caption"
        >
          공유하기
        </Button>
      )}
    </li>
  );
}
