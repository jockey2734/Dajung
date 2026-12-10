"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { FileText, LockKeyhole, NotebookPen, RefreshCw, Search, Trash2 } from "lucide-react";

import { NewNoteDialog } from "@/components/notes/new-note-dialog";

import { EmptyState } from "@/components/shell/empty-state";
import { PageHeader } from "@/components/shell/page-header";
import { DocumentUploadDialog } from "@/components/files/document-upload-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFiles } from "@/lib/use-files";
import { useRole } from "@/lib/role-context";
import { docTypeLabel } from "@/lib/doc-types";
import type { FileEntry } from "@/types/files";

function RestrictedBadge() {
  return (
    <span
      aria-label="제한 자료"
      className="inline-flex h-6 items-center gap-1 rounded-full border border-primary/25 bg-primary-soft px-2 text-caption-bold text-primary"
      title="제한 자료"
    >
      <LockKeyhole className="h-3 w-3" aria-hidden="true" />
      제한
    </span>
  );
}

// The 정보 page owns this curated file (ADR-035); its edit link goes there.
// 이 정리 파일은 정보 페이지 몫이다 (ADR-035). 편집 링크도 그리로.
const CURRENT_INFO_FILE = "현재_정보.md";

function CuratedBadge() {
  return (
    <span
      className="inline-flex h-6 items-center rounded-full bg-primary px-2 text-caption-bold text-primary-foreground"
      title="정리 자료 — 다정 AI가 원자료보다 먼저 봅니다"
    >
      정리
    </span>
  );
}

// Where a curated note is edited, or null when this viewer cannot edit it: restricted
// notes are for owner and president (ADR-036). An unknown role lets the API decide.
// 정리 노트를 고치는 곳. 이 사람이 못 고치면 null — 제한 노트는 owner·회장만 (ADR-036).
// 역할을 모르면 API가 판단하게 둔다.
function editHref(file: FileEntry, canEditRestricted: boolean): string | null {
  if (!file.curated) return null;
  if (file.source_file === CURRENT_INFO_FILE) return "/info";
  if (file.restricted && !canEditRestricted) return null;
  return `/files/notes/${encodeURIComponent(file.doc_id)}`;
}

// 정리 · 제한 badges and the edit link, shared by the table and the phone rows.
// 정리·제한 배지와 편집 링크 — 표와 휴대폰 행이 같이 쓴다.
function FileBadges({ file, canEditRestricted }: { file: FileEntry; canEditRestricted: boolean }) {
  const href = editHref(file, canEditRestricted);
  return (
    <>
      {file.curated && <CuratedBadge />}
      {file.restricted && <RestrictedBadge />}
      {href && (
        <Link
          href={href}
          aria-label={`${file.source_file} 편집`}
          className="inline-flex h-6 items-center gap-1 rounded-full border border-primary/30 px-2 text-caption-bold text-primary hover:bg-primary-soft"
        >
          <NotebookPen className="h-3 w-3" aria-hidden="true" />
          {href === "/info" ? "정보에서 편집" : "편집"}
        </Link>
      )}
    </>
  );
}

function FileName({ file, canEditRestricted }: { file: FileEntry; canEditRestricted: boolean }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <FileText className="h-4 w-4 shrink-0 text-taupe" aria-hidden="true" />
      <span className="min-w-0 break-words font-medium text-ink">{file.source_file}</span>
      <FileBadges file={file} canEditRestricted={canEditRestricted} />
    </div>
  );
}

// "활동/소모임 공지.docx" → ["활동", "소모임 공지.docx"]; a top-level file has no folder.
// "활동/소모임 공지.docx" → ["활동", "소모임 공지.docx"]. 최상위 파일은 폴더가 없다.
export function splitPath(path: string): [string, string] {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? ["", path] : [path.slice(0, cut), path.slice(cut + 1)];
}

function FilesEmpty({ hasSearch }: { hasSearch: boolean }) {
  return (
    <div className="rounded-md border border-card-border bg-canvas">
      {hasSearch ? (
        <EmptyState title="검색 결과가 없습니다" hint="파일명의 일부만 넣어 다시 찾아보세요." />
      ) : (
        <EmptyState
          title="인덱싱된 자료가 없습니다"
          hint="자료가 색인되면 다정 AI가 답할 때 여기 자료를 찾아봅니다."
        />
      )}
    </div>
  );
}

function DeleteButton({ file, onDeleteRequest }: { file: FileEntry; onDeleteRequest: (file: FileEntry) => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`${file.source_file} 삭제`}
      className="text-taupe hover:text-semantic-error"
      onClick={() => onDeleteRequest(file)}
    >
      <Trash2 className="size-4" />
    </Button>
  );
}

function FilesTable({
  files,
  onDeleteRequest,
  canEditRestricted,
}: {
  files: FileEntry[];
  onDeleteRequest?: (file: FileEntry) => void;
  canEditRestricted: boolean;
}) {
  return (
    <div className="hidden w-full overflow-x-auto rounded-md border border-card-border bg-canvas md:block">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-hairline bg-primary-soft text-caption-bold text-primary">
            <th className="px-4 py-3">파일명</th>
            <th className="px-4 py-3">종류</th>
            <th className="px-4 py-3">학기</th>
            <th className="px-4 py-3 text-right">청크 수</th>
            {onDeleteRequest && <th className="px-4 py-3 w-12" />}
          </tr>
        </thead>
        <tbody className="text-body-sm">
          {files.map((file) => (
            <tr
              key={file.doc_id}
              className="border-b border-hairline transition-colors last:border-b-0 hover:bg-primary-soft/40"
            >
              <td className="max-w-[34rem] px-4 py-3">
                <FileName file={file} canEditRestricted={canEditRestricted} />
              </td>
              <td className="px-4 py-3 text-mocha">{docTypeLabel(file.doc_type)}</td>
              <td className="px-4 py-3 text-taupe">{file.semester ?? "-"}</td>
              <td className="px-4 py-3 text-right font-mono text-ink">{file.chunk_count}</td>
              {onDeleteRequest && (
                <td className="px-4 py-3 text-right">
                  <DeleteButton file={file} onDeleteRequest={onDeleteRequest} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilesCardList({
  files,
  onDeleteRequest,
  canEditRestricted,
}: {
  files: FileEntry[];
  onDeleteRequest?: (file: FileEntry) => void;
  canEditRestricted: boolean;
}) {
  return (
    // Phones: one compact row per file — name, then folder, then kind · semester and
    // badges. The chunk count is an indexing detail and stays in the wide table.
    // 휴대폰: 파일마다 짧은 행 하나 — 이름, 폴더, 종류·학기와 배지. 청크 수는 색인
    // 세부라 넓은 화면 표에만 둔다.
    <ul className="flex flex-col overflow-hidden rounded-md border border-card-border bg-canvas md:hidden">
      {files.map((file) => {
        const [folder, name] = splitPath(file.source_file);
        return (
          <li
            key={file.doc_id}
            className="flex items-start gap-3 border-b border-hairline px-3 py-3 last:border-b-0"
          >
            <FileText className="mt-0.5 size-4 shrink-0 text-taupe" aria-hidden="true" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="line-clamp-2 break-all font-medium text-ink">{name}</p>
              {folder && <p className="truncate text-caption text-taupe">{folder}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-mocha">
                <span>
                  {docTypeLabel(file.doc_type)} · {file.semester ?? "학기 미상"}
                </span>
                <FileBadges file={file} canEditRestricted={canEditRestricted} />
              </div>
            </div>
            {onDeleteRequest && <DeleteButton file={file} onDeleteRequest={onDeleteRequest} />}
          </li>
        );
      })}
    </ul>
  );
}

// Embedded mode (S21 admin docs tab) drops the page chrome, adds a refresh
// button (uploads index in the background — the list lags until re-fetched)
// and a per-row delete request hook. /files renders it with no props, so
// the staff-facing page is the S9 list plus upload (2026-12-10).
// embedded 모드(S21 관리자 문서 탭)는 페이지 크롬을 빼고 새로고침 버튼
// (업로드는 백그라운드 인덱싱 — 재조회 전까지 목록이 뒤처짐)과 행 단위 삭제
// 요청을 붙인다. /files는 prop 없이 렌더하므로 staff용 화면은 S9 목록에
// 업로드만 더한 것이다 (2026-12-10).
export function FilesClient({
  embedded = false,
  onDeleteRequest,
  reloadKey = 0,
}: {
  embedded?: boolean;
  onDeleteRequest?: (file: FileEntry) => void;
  reloadKey?: number;
} = {}) {
  const [internalReload, setInternalReload] = useState(0);
  const { files, loading, error } = useFiles(reloadKey + internalReload);
  const [query, setQuery] = useState("");
  const role = useRole();
  const canEditRestricted = role === null || role === "owner" || role === "president";

  const filteredFiles = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return [...files]
      .filter((file) => file.source_file.toLocaleLowerCase().includes(normalizedQuery))
      .sort((a, b) => a.source_file.localeCompare(b.source_file, "ko"));
  }, [files, query]);

  if (loading && files.length === 0) {
    return <div className="p-8 text-center text-taupe">로딩 중...</div>;
  }

  const toolbar = (
    <div className="flex items-center gap-2">
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-taupe" />
        <Input
          aria-label="파일명 검색"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="파일명 검색"
          className="bg-canvas pl-8"
        />
      </div>
      {!embedded && <NewNoteDialog />}
      {!embedded && (
        <DocumentUploadDialog canDelete={role === "owner" || role === "president"} />
      )}
      {embedded && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="목록 새로고침"
          onClick={() => setInternalReload((n) => n + 1)}
        >
          <RefreshCw className="size-4" />
        </Button>
      )}
    </div>
  );

  return (
    <div
      className={
        embedded
          ? "flex w-full flex-col gap-4"
          : "mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 pb-20 sm:p-6"
      }
    >
      {/* The standalone page gets the themed title band with search as its action;
          the admin tab embeds a compact row instead.
          단독 페이지는 검색을 동작으로 둔 테마 제목 띠, 관리 탭 안에서는 간단한 줄. */}
      {embedded ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <p className="text-caption text-taupe">{files.length}개 자료</p>
          {toolbar}
        </div>
      ) : (
        <PageHeader icon={FileText} title="자료 목록" action={toolbar}>
          <p>{files.length}개 자료 · 다정 AI가 답할 때 찾아보는 동아리 자료</p>
        </PageHeader>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-semantic-error/20 bg-semantic-error-soft p-3 text-sm text-semantic-error"
        >
          {error}
        </div>
      )}

      {!error && filteredFiles.length === 0 ? (
        <FilesEmpty hasSearch={query.trim().length > 0} />
      ) : (
        !error && (
          <>
            <FilesTable
              files={filteredFiles}
              onDeleteRequest={onDeleteRequest}
              canEditRestricted={canEditRestricted}
            />
            <FilesCardList
              files={filteredFiles}
              onDeleteRequest={onDeleteRequest}
              canEditRestricted={canEditRestricted}
            />
          </>
        )
      )}
    </div>
  );
}
