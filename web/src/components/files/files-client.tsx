"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { CircleHelp, Lock, NotebookPen, RefreshCw, Search, Trash2 } from "lucide-react";

import { NewNoteDialog } from "@/components/notes/new-note-dialog";

import { EmptyState } from "@/components/shell/empty-state";
import { DocumentUploadDialog } from "@/components/files/document-upload-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useFiles } from "@/lib/use-files";
import { useBudgetFiles } from "@/lib/use-budget-files";
import { useSharedFiles } from "@/lib/use-shared-files";
import { useRole } from "@/lib/role-context";
import { docTypeLabel } from "@/lib/doc-types";
import {
  UNKNOWN_YEAR,
  filterFiles,
  periodLabel,
  sortFiles,
  splitExt,
  typeCounts,
  yearOptions,
  type FileSort,
} from "@/lib/files-view";
import { cn } from "@/lib/utils";
import { BudgetFilesSection } from "./budget-files-section";
import { FormatIcon, RestrictedBadge, SHEET, TypePill } from "./file-bits";
import { FilePreviewPanel } from "./file-preview";
import { KindStrip } from "./kind-strip";
import { SharedFilesShelf } from "./shared-files-shelf";
import type { FileEntry } from "@/types/files";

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

// Research notes (tea, coffee, equipment) open read-only below the owner (ADR-036, 2026-12-16).
// 연구 노트(차·커피·다구)는 owner가 아니면 읽기로 열린다 (ADR-036, 2026-12-16).
const RESEARCH_DOC_TYPES = new Set(["tea_knowledge", "coffee_knowledge", "equipment"]);

// 정리 · 제한 badges and the edit link, shared by the table and the phone rows.
// 정리·제한 배지와 편집 링크 — 표와 휴대폰 행이 같이 쓴다.
function FileBadges({ file, canEditRestricted }: { file: FileEntry; canEditRestricted: boolean }) {
  const role = useRole();
  const href = editHref(file, canEditRestricted);
  const viewOnly = role !== null && role !== "owner" && RESEARCH_DOC_TYPES.has(file.doc_type);
  return (
    <>
      {file.curated && <CuratedBadge />}
      {file.restricted && <RestrictedBadge />}
      {href && (
        <Link
          href={href}
          onClick={(event) => event.stopPropagation()}
          aria-label={`${file.source_file} ${viewOnly ? "보기" : "편집"}`}
          className="inline-flex h-6 items-center gap-1 rounded-full border border-primary/30 px-2 text-caption-bold text-primary hover:bg-primary-soft"
        >
          <NotebookPen className="h-3 w-3" aria-hidden="true" />
          {href === "/info" ? "정보에서 편집" : viewOnly ? "보기" : "편집"}
        </Link>
      )}
    </>
  );
}

function FileName({
  file,
  canEditRestricted,
  onOpen,
}: {
  file: FileEntry;
  canEditRestricted: boolean;
  onOpen: (file: FileEntry) => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <FormatIcon name={file.source_file} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(file);
          }}
          className="min-w-0 text-left font-medium break-words text-ink hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <NameWithExt name={file.source_file} />
        </button>
        <FileBadges file={file} canEditRestricted={canEditRestricted} />
      </div>
    </div>
  );
}

// The title in ink and the extension muted, so titles scan quickly (운하 2026-12-15).
// 제목은 진하게, 확장자는 옅게 — 제목이 빨리 읽히도록 (운하 2026-12-15).
function NameWithExt({ name }: { name: string }) {
  const [title, ext] = splitExt(name);
  return (
    <>
      {title}
      {ext && <span className="font-normal text-taupe">{ext}</span>}
    </>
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
    <div className={SHEET}>
      {hasSearch ? (
        <EmptyState title="맞는 자료가 없습니다" hint="종류·연도를 전체로 바꾸거나 파일명의 일부만 넣어 보세요." />
      ) : (
        <EmptyState
          title="인덱싱된 자료가 없습니다"
          hint="자료가 색인되면 다정 AI가 답할 때 여기 자료를 찾아봅니다."
        />
      )}
    </div>
  );
}

// In the wide table the trash shows on row hover or focus, soft red on hover; phone
// cards always show it, since touch has no hover (운하 2026-12-13).
// 넓은 표에선 휴지통이 줄에 마우스를 올리거나 초점이 올 때 보이고 마우스를 올리면 옅은
// 빨강. 휴대폰 카드는 마우스가 없어 늘 보인다 (운하 2026-12-13).
function DeleteButton({
  file,
  onDeleteRequest,
  reveal = false,
}: {
  file: FileEntry;
  onDeleteRequest: (file: FileEntry) => void;
  reveal?: boolean;
}) {
  if (file.minutes_id) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`${file.source_file} 삭제`}
      className={cn(
        "text-taupe hover:bg-semantic-error-soft hover:text-semantic-error focus-visible:opacity-100",
        reveal && "opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100",
      )}
      onClick={(event) => {
        event.stopPropagation();
        onDeleteRequest(file);
      }}
    >
      <Trash2 className="size-4" />
    </Button>
  );
}

const PIECES_HELP = "다정 AI가 답의 근거를 찾으려고 문서를 나눈 문단 조각 수입니다";

// Admin tab only: checkboxes for bulk delete (운하 2026-12-13).
// 관리 탭 전용: 일괄 삭제용 체크 상자 (운하 2026-12-13).
interface Selection {
  has: (file: FileEntry) => boolean;
  toggle: (file: FileEntry) => void;
  all: boolean | "indeterminate";
  toggleAll: () => void;
}

function RowCheck({ file, selection }: { file: FileEntry; selection: Selection }) {
  // Minutes are deleted on their own page (ADR-048).
  // 회의록은 제 페이지에서 지운다 (ADR-048).
  if (file.minutes_id) return null;
  return (
    <Checkbox
      aria-label={`${file.source_file} 선택`}
      checked={selection.has(file)}
      onCheckedChange={() => selection.toggle(file)}
      onClick={(event) => event.stopPropagation()}
    />
  );
}

function FilesTable({
  files,
  onDeleteRequest,
  canEditRestricted,
  onOpen,
  selection,
}: {
  files: FileEntry[];
  onDeleteRequest?: (file: FileEntry) => void;
  canEditRestricted: boolean;
  onOpen: (file: FileEntry) => void;
  selection?: Selection;
}) {
  return (
    // A frosted sheet floating over the mesh (운하 improve.md, 2026-12-15).
    // 메시 위에 뜬 반투명 시트 (운하 improve.md, 2026-12-15).
    <div className={cn("hidden w-full overflow-x-auto md:block", SHEET)}>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-primary-soft/70 bg-primary-soft/45 text-caption-bold text-primary">
            {selection && (
              <th className="w-10 py-3 pr-0 pl-4">
                <Checkbox
                  aria-label="보이는 자료 모두 선택"
                  checked={selection.all}
                  onCheckedChange={selection.toggleAll}
                  className="bg-canvas"
                />
              </th>
            )}
            <th className="px-4 py-3">파일명</th>
            <th className="px-4 py-3">종류</th>
            <th className="px-4 py-3">시기</th>
            <th className="px-4 py-3 text-right whitespace-nowrap">
              <span className="inline-flex items-center gap-1" title={PIECES_HELP}>
                AI 조각
                <CircleHelp aria-hidden className="size-3.5 opacity-70" />
                <span className="sr-only">: {PIECES_HELP}</span>
              </span>
            </th>
            {onDeleteRequest && <th className="w-12 px-4 py-3" />}
          </tr>
        </thead>
        <tbody className="text-body-sm">
          {files.map((file) => (
            // The whole row opens the preview; the name is the keyboard way in.
            // 줄 전체를 누르면 미리 보기. 키보드는 파일명 버튼으로.
            <tr
              key={file.doc_id}
              onClick={() => onOpen(file)}
              className={cn(
                // Hover: a soft tint and a thin accent line on the left edge.
                // hover: 옅은 색과 왼쪽 가장자리의 가는 강조선.
                "group/row cursor-pointer border-b border-primary-soft/60 transition-colors last:border-b-0 hover:bg-primary-soft/40",
                "[&>td:first-child]:shadow-[inset_2px_0_0_transparent] [&>td:first-child]:transition-shadow hover:[&>td:first-child]:shadow-[inset_2px_0_0_var(--primary)]",
                selection?.has(file) && "bg-primary-soft/30",
              )}
            >
              {selection && (
                <td className="w-10 py-2.5 pr-0 pl-4" onClick={(event) => event.stopPropagation()}>
                  <RowCheck file={file} selection={selection} />
                </td>
              )}
              <td className="max-w-[34rem] px-4 py-2.5">
                <FileName file={file} canEditRestricted={canEditRestricted} onOpen={onOpen} />
              </td>
              <td className="px-4 py-2.5">
                <TypePill docType={file.doc_type} />
              </td>
              <td className="px-4 py-2.5 whitespace-nowrap text-taupe">{periodLabel(file.semester) ?? "-"}</td>
              <td className="px-4 py-2.5 text-right whitespace-nowrap text-mocha">{file.chunk_count}조각</td>
              {onDeleteRequest && (
                <td className="px-4 py-2.5 text-right">
                  <DeleteButton file={file} onDeleteRequest={onDeleteRequest} reveal />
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
  onOpen,
  selection,
}: {
  files: FileEntry[];
  onDeleteRequest?: (file: FileEntry) => void;
  canEditRestricted: boolean;
  onOpen: (file: FileEntry) => void;
  selection?: Selection;
}) {
  return (
    // Phones: one compact row per file — name, then folder, then kind · period and
    // badges. The chunk count is an indexing detail and stays in the wide table.
    // 휴대폰: 파일마다 짧은 행 하나 — 이름, 폴더, 종류·시기와 배지. 청크 수는 색인
    // 세부라 넓은 화면 표에만 둔다.
    <ul className={cn("flex flex-col overflow-hidden md:hidden", SHEET)}>
      {files.map((file) => {
        const [folder, name] = splitPath(file.source_file);
        return (
          <li
            key={file.doc_id}
            onClick={() => onOpen(file)}
            className="flex cursor-pointer items-start gap-3 border-b border-primary-soft/70 px-3 py-3 last:border-b-0"
          >
            {selection && (
              <span className="pt-2" onClick={(event) => event.stopPropagation()}>
                <RowCheck file={file} selection={selection} />
              </span>
            )}
            <FormatIcon name={file.source_file} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpen(file);
                }}
                className="line-clamp-2 text-left font-medium break-all text-ink"
              >
                <NameWithExt name={name} />
              </button>
              {folder && <p className="truncate text-caption text-taupe">{folder}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-mocha">
                <TypePill docType={file.doc_type} />
                <span>{periodLabel(file.semester) ?? "시기 미상"}</span>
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
  onBulkDeleteRequest,
  actions: extraActions,
  notice,
  reloadKey = 0,
  initialQuery = "",
}: {
  embedded?: boolean;
  onDeleteRequest?: (file: FileEntry) => void;
  // Admin tab: checkboxes and a bulk bar; the tab owns the confirm (2026-12-13).
  // 관리 탭: 체크 상자와 일괄 막대. 확인 창은 탭이 맡는다 (2026-12-13).
  onBulkDeleteRequest?: (files: FileEntry[]) => void;
  // Admin tab: its upload button joins the one toolbar row (2026-12-13).
  // 관리 탭: 자료 올리기 버튼이 한 줄 도구 막대에 들어온다 (2026-12-13).
  actions?: ReactNode;
  // Admin tab: shown under the toolbar row (indexing chips).
  // 관리 탭: 도구 줄 아래에 보인다 (색인 중 칩).
  notice?: ReactNode;
  reloadKey?: number;
  // /files?q=… from the 피드백 tab's "자료에서 보기" link (2026-12-13).
  // 피드백 탭의 "자료에서 보기" 링크가 여는 /files?q=… (2026-12-13).
  initialQuery?: string;
} = {}) {
  const [internalReload, setInternalReload] = useState(0);
  const { files, loading, error } = useFiles(reloadKey + internalReload);
  // The 공유 파일 shelf belongs to the 자료 page; the admin tab gets its own view later.
  // 공유 파일 칸은 자료 페이지 것이다. 관리 탭은 나중에 제 화면을 받는다.
  const sharedFiles = useSharedFiles(!embedded);
  const budgetFiles = useBudgetFiles(!embedded);
  const [query, setQuery] = useState(initialQuery);
  // Type pills, year and sort (운하 2026-12-13); all on the client.
  // 종류 알약·연도·정렬 (운하 2026-12-13). 모두 브라우저에서.
  const [type, setType] = useState("all");
  const [year, setYear] = useState("all");
  const [sort, setSort] = useState<FileSort>("name");
  const [restrictedOnly, setRestrictedOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  // A new filter or a reload starts a fresh selection, so nothing hidden stays picked.
  // 필터가 바뀌거나 다시 불러오면 선택을 비워, 안 보이는 것이 선택된 채 남지 않게 한다.
  const selectionKey = `${type}|${year}|${query}|${restrictedOnly}|${reloadKey}|${internalReload}`;
  const [seenSelectionKey, setSeenSelectionKey] = useState(selectionKey);
  if (seenSelectionKey !== selectionKey) {
    setSeenSelectionKey(selectionKey);
    setSelected(new Set());
  }
  const [previewing, setPreviewing] = useState<FileEntry | null>(null);
  const router = useRouter();
  const open = (file: FileEntry) =>
    file.minutes_id ? router.push(`/minutes/${encodeURIComponent(file.minutes_id)}`) : setPreviewing(file);
  const role = useRole();
  const canEditRestricted = role === null || role === "owner" || role === "president";

  const filteredFiles = useMemo(
    () => sortFiles(filterFiles(files, { type, year, query, restrictedOnly }), sort),
    [files, type, year, query, restrictedOnly, sort],
  );
  const restrictedCount = useMemo(() => files.filter((file) => file.restricted).length, [files]);
  const pickable = filteredFiles.filter((file) => !file.minutes_id);
  const picked = pickable.filter((file) => selected.has(file.doc_id));
  const selection: Selection | undefined = onBulkDeleteRequest
    ? {
        has: (file) => selected.has(file.doc_id),
        toggle: (file) =>
          setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(file.doc_id)) next.delete(file.doc_id);
            else next.add(file.doc_id);
            return next;
          }),
        all: picked.length === 0 ? false : picked.length === pickable.length ? true : "indeterminate",
        toggleAll: () =>
          setSelected(
            picked.length === pickable.length ? new Set() : new Set(pickable.map((file) => file.doc_id)),
          ),
      }
    : undefined;
  const types = useMemo(() => typeCounts(files), [files]);
  const years = useMemo(() => yearOptions(files), [files]);
  const filtering = query.trim() !== "" || type !== "all" || year !== "all" || restrictedOnly;

  if (loading && files.length === 0) {
    return <div className="p-8 text-center text-taupe">로딩 중...</div>;
  }

  const actions = (
    <div className="flex items-center gap-2">
      {!embedded && <NewNoteDialog />}
      {!embedded && <DocumentUploadDialog canDelete={role === "owner" || role === "president"} />}
      {embedded && (
        <Button variant="ghost" size="icon" aria-label="목록 새로고침" onClick={() => setInternalReload((n) => n + 1)}>
          <RefreshCw className="size-4" />
        </Button>
      )}
      {extraActions}
    </div>
  );

  const selectClass =
    "h-9 rounded-lg border border-hairline bg-canvas px-2.5 text-body-sm text-ink focus-visible:border-primary focus-visible:outline-none";

  // One row of kinds at every width; KindStrip adds the edge fades and, for mouse
  // users, the scroll arrows (운하 improve.md, 2026-12-15).
  // 종류 알약은 어느 너비에서나 한 줄. 가장자리 흐림과 마우스용 스크롤 화살표는
  // KindStrip이 맡는다 (운하 improve.md, 2026-12-15).
  const kindEntries = [{ type: "all", count: files.length }, ...types];
  const kindBar = (
    <KindStrip contentKey={kindEntries.map((entry) => `${entry.type}:${entry.count}`).join("|")}>
      {kindEntries.map((entry) => {
        const on = entry.type === type;
        return (
          <button
            key={entry.type}
            type="button"
            aria-pressed={on}
            onClick={() => setType(entry.type)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-body-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "border-hairline bg-canvas/80 text-mocha hover:border-hairline-strong hover:text-ink",
            )}
          >
            {entry.type === "all" ? "전체" : docTypeLabel(entry.type)}{" "}
            <span className={on ? "opacity-80" : "text-taupe"}>{entry.count}</span>
          </button>
        );
      })}
    </KindStrip>
  );

  // Search, year, sort and 제한 — the controls that narrow the list.
  // 검색·연도·정렬·제한 — 목록을 좁히는 조절 장치.
  const controls = (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative w-full sm:w-64 lg:w-56 xl:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-taupe" />
          <Input
            aria-label="파일명 검색"
            name="q"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="파일명 검색…"
            className="h-9 bg-canvas/90 pl-8"
          />
        </div>
        {/* Year, sort and 제한 share one row on phones too (운하 2026-12-15).
            연도·정렬·제한은 휴대폰에서도 한 줄 (운하 2026-12-15). */}
        <div className="flex gap-2">
          <select
            aria-label="연도"
            value={year}
            onChange={(event) => setYear(event.target.value)}
            className={cn(selectClass, "min-w-0 max-sm:flex-1")}
          >
            <option value="all">전체 연도</option>
            {years.map((value) => (
              <option key={value} value={value}>
                {value === UNKNOWN_YEAR ? "시기 미상" : `${value}년`}
              </option>
            ))}
          </select>
          <select
            aria-label="정렬"
            value={sort}
            onChange={(event) => setSort(event.target.value as FileSort)}
            className={cn(selectClass, "min-w-0 max-sm:flex-1")}
          >
            <option value="name">파일명순</option>
            <option value="semester">최신순</option>
            <option value="chunks">AI 조각 많은순</option>
          </select>
          {/* 제한 is an access filter, not a kind, so it sits with search and sort (운하
              2026-12-15); on, it takes the page accent like the kind pills.
              제한은 종류가 아니라 접근 거르기라 검색·정렬 옆에 둔다 (운하 2026-12-15).
              켜면 종류 알약처럼 페이지 강조색. */}
          {restrictedCount > 0 && (
            <button
              type="button"
              aria-pressed={restrictedOnly}
              aria-label={`제한 문서만 ${restrictedCount}`}
              onClick={() => setRestrictedOnly((on) => !on)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-body-sm whitespace-nowrap transition-colors",
                restrictedOnly
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-hairline bg-canvas text-mocha hover:border-hairline-strong hover:text-ink",
              )}
            >
              <Lock aria-hidden className="size-3.5" />
              <span className="sm:hidden">제한</span>
              <span className="hidden sm:inline">제한 문서만</span>{" "}
              <span className={restrictedOnly ? "opacity-80" : "text-taupe"}>{restrictedCount}</span>
            </button>
          )}
        </div>
    </div>
  );

  // The page's one toolbar (운하 improve.md, 2026-12-15): count, the controls, and
  // the page actions on the right. The admin tab keeps its own compact row.
  // 페이지의 도구 막대 하나 (운하 improve.md, 2026-12-15): 개수, 조절 장치, 오른쪽에
  // 페이지 동작. 관리 탭은 제 간단한 줄을 그대로 쓴다.
  const countLabel = (
    <p className="shrink-0 text-body-sm text-mocha tabular-nums">
      <span className="font-semibold text-ink">{files.length}개 자료</span>
      {filtering && <span className="text-taupe"> · {filteredFiles.length}개 보는 중</span>}
    </p>
  );

  return (
    <div
      className={
        embedded
          ? "flex w-full flex-col gap-4"
          : "mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 pb-20 sm:p-6 sm:pt-7"
      }
    >
      {/* No title box: the top nav already says 자료 (운하 improve.md, 2026-12-15).
          The h1 stays for screen readers.
          제목 상자 없음: 위 탭이 이미 자료라고 말한다 (운하 improve.md, 2026-12-15). h1은
          화면 읽기용으로 남긴다. */}
      {embedded ? (
        <>
          <div className="flex items-center justify-between gap-3">
            {countLabel}
            {actions}
          </div>
          {files.length > 0 && controls}
        </>
      ) : (
        <>
          <h1 className="sr-only">자료 목록</h1>
          {sharedFiles.length > 0 && <SharedFilesShelf files={sharedFiles} />}
          {budgetFiles.length > 0 && <BudgetFilesSection files={budgetFiles} />}
          {/* Screen readers: the list is not part of the sections above.
              화면 읽기: 아래 목록은 위 칸들에 속하지 않는다. */}
          {sharedFiles.length + budgetFiles.length > 0 && <h2 className="sr-only">전체 자료</h2>}
          <div data-files-toolbar="" className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-3">
            <div className="flex items-center justify-between gap-3 lg:contents">
              {countLabel}
              <div className="lg:order-last lg:ml-auto">{actions}</div>
            </div>
            {files.length > 0 && controls}
          </div>
        </>
      )}

      {notice}
      {files.length > 0 && kindBar}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-semantic-error/20 bg-semantic-error-soft p-3 text-sm text-semantic-error"
        >
          {error}
        </div>
      )}

      {!error && filteredFiles.length === 0 ? (
        <FilesEmpty hasSearch={filtering} />
      ) : (
        !error && (
          <>
            {onBulkDeleteRequest && picked.length > 0 && (
              <div
                role="region"
                aria-label="선택한 자료"
                className="flex animate-in items-center justify-between gap-3 rounded-xl border border-hairline bg-surface px-4 py-2.5 duration-200 fade-in slide-in-from-top-1"
              >
                <span className="text-body-sm font-semibold text-ink">{picked.length}개 선택됨</span>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                    선택 해제
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onBulkDeleteRequest(picked)}
                    className="border-semantic-error/40 text-semantic-error hover:bg-semantic-error-soft hover:text-semantic-error"
                  >
                    <Trash2 aria-hidden className="size-4" />
                    선택 삭제
                  </Button>
                </div>
              </div>
            )}
            <FilesTable
              files={filteredFiles}
              onDeleteRequest={onDeleteRequest}
              canEditRestricted={canEditRestricted}
              onOpen={open}
              selection={selection}
            />
            <FilesCardList
              files={filteredFiles}
              onDeleteRequest={onDeleteRequest}
              canEditRestricted={canEditRestricted}
              onOpen={open}
              selection={selection}
            />
          </>
        )
      )}
      <FilePreviewPanel file={previewing} onClose={() => setPreviewing(null)} />
    </div>
  );
}
