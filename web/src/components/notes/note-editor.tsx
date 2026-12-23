"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Heading2, List, Lock, NotebookPen } from "lucide-react";
import { NoteHistory } from "@/components/notes/note-history";
import { NotePreview } from "@/components/notes/note-preview";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LIST_MARK, markLines } from "@/lib/info-markdown";
import { formatSaved } from "@/lib/use-info";
import { MAX_NOTE_CHARS, folderLabel, useNote } from "@/lib/use-note";
import type { NoteIndexStatus, NoteOut } from "@/types/notes";

const STATUS_TEXT: Record<NoteIndexStatus, string> = {
  pending: "답변 반영 중…",
  done: "답변에 반영됨",
  failed: "반영 실패 — 운영자에게 알려 주세요",
};

type Draft = { body: string; semester: string };
type Base = Draft & { hash: string };

function baseOf(note: NoteOut): Base {
  return { body: note.body, semester: note.semester, hash: note.content_hash };
}

// Edit one curated note under data/knowledge/ (ADR-036). The frontmatter stays hidden
// and untouched; only the body and the semester are edited.
// data/knowledge/ 정리 노트 하나를 고친다 (ADR-036). frontmatter는 숨기고 그대로 두며,
// 본문과 학기만 고친다.
// Notes use ## for sections (# is the title), unlike the 정보 box's ###.
// 노트는 섹션에 ##를 쓴다 (#은 제목). 정보 칸의 ###와 다르다.
const NOTE_HEADING_MARK = "## ";

export function NoteEditor({ docId }: { docId: string }) {
  const { note, loading, error, pollStopped, save, listVersions, getVersion, restore, setHidden } =
    useNote(docId);
  const [draft, setDraft] = useState<Draft>({ body: "", semester: "" });
  const [base, setBase] = useState<Base | null>(null);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const dirty =
    base !== null && (draft.body.trim() !== base.body.trim() || draft.semester.trim() !== base.semester);

  // Take a newly loaded note unless the user is mid-edit; an edit keeps its own base
  // hash, so saving over someone else's change is a 409, not an overwrite.
  // 편집 중이 아니면 새로 읽은 노트를 받는다. 편집 중이면 시작한 해시를 지켜, 다른
  // 사람의 고침 위 저장이 덮어쓰기가 아니라 409가 된다.
  if (note && note.content_hash !== base?.hash && !dirty) {
    const next = baseOf(note);
    setBase(next);
    setDraft({ body: next.body, semester: next.semester });
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // The same editing help as the 정보 page (운하 2026-12-15): mark the lines under the
  // cursor, then put the cursor back without moving the page or the box.
  // 정보 페이지와 같은 편집 도움 (운하 2026-12-15): 커서가 있는 줄에 표시를 붙이고,
  // 페이지와 입력칸을 움직이지 않고 커서를 되돌린다.
  function mark(prefix: string) {
    const box = bodyRef.current;
    if (!box) return;
    const next = markLines(draft.body, box.selectionStart, box.selectionEnd, prefix);
    if (next.text.length > MAX_NOTE_CHARS) return;
    const boxTop = box.scrollTop;
    const pageTop = window.scrollY;
    setDraft((d) => ({ ...d, body: next.text }));
    requestAnimationFrame(() => {
      box.focus({ preventScroll: true });
      box.setSelectionRange(next.start, next.end);
      box.scrollTop = boxTop;
      if (window.scrollY !== pageTop) window.scrollTo({ top: pageTop });
    });
  }

  // The box grows with its text (at least 20rem, at most 70% of the screen, then it
  // scrolls), keeping the page where it is while it measures.
  // 입력칸이 글에 맞춰 자란다 (최소 20rem, 최대 화면의 70%, 그 뒤는 안에서 스크롤).
  // 높이를 재는 동안 페이지 위치는 그대로 둔다.
  useLayoutEffect(() => {
    const box = bodyRef.current;
    if (!box || preview) return;
    const pageTop = window.scrollY;
    const boxTop = box.scrollTop;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + 2}px`;
    box.scrollTop = boxTop;
    if (window.scrollY !== pageTop) window.scrollTo({ top: pageTop });
  }, [draft.body, preview, loading]);

  function adopt(next: NoteOut) {
    const fresh = baseOf(next);
    setBase(fresh);
    setDraft({ body: fresh.body, semester: fresh.semester });
  }

  async function handleSave() {
    if (!base) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await save(base.hash, draft.body, draft.semester.trim());
      if (result.ok) adopt(result.note);
      else setMessage(result.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="p-6 text-body-sm text-taupe">불러오는 중…</p>;
  if (error || !note) {
    return (
      <div className="flex flex-col gap-3 p-6">
        <p role="alert" className="text-body-sm text-semantic-error">
          {error ?? "노트를 불러오지 못했습니다."}
        </p>
        <Link href="/files" className="text-body-sm text-primary underline">
          자료 목록으로
        </Link>
      </div>
    );
  }

  const status =
    note.index_status === null
      ? null
      : pollStopped
        ? "반영 확인이 늦어지고 있습니다 — 잠시 뒤 새로고침하세요."
        : STATUS_TEXT[note.index_status];

  const back = (
    <Button variant="ghost" size="sm" asChild>
      <Link href="/files">
        <ArrowLeft className="size-4" />
        자료 목록
      </Link>
    </Button>
  );

  // Research notes (tea, coffee, equipment) are read-only below the owner (ADR-036, 2026-12-16).
  // 연구 노트(차·커피·다구)는 owner가 아니면 읽기만 (ADR-036, 2026-12-16).
  const readOnly = !note.can_edit;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <PageHeader icon={NotebookPen} title={note.name.replaceAll("_", " ")} action={back} keepDetails>
        {readOnly ? (
          <p className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-canvas px-2.5 py-1 text-caption-bold text-mocha">
              <Lock aria-hidden className="size-3.5" />
              연구 노트 · 읽기 전용
            </span>
            <span>정리 자료 · {folderLabel(note.folder)} — 운하가 조사·검증한 노트라 운하만 고칠 수 있습니다.</span>
          </p>
        ) : (
          <>
            <p>
              정리 자료 · {folderLabel(note.folder)}
              {note.restricted ? " · 제한 노트" : ""} — 저장하면 잠시 뒤 다정 AI의 답에 반영됩니다.
            </p>
            <p>연락처·계좌번호 같은 개인정보는 적지 마세요.</p>
          </>
        )}
        <p className="text-ink">
          {note.saved_at
            ? `마지막 저장: ${formatSaved(note.saved_at)} · ${note.saved_by_name ?? "알 수 없음"}`
            : "웹에서 저장한 적 없음 (서버 원본)"}
          {status && ` · ${status}`}
        </p>
      </PageHeader>

      {readOnly ? (
        <section className="flex flex-col gap-3 rounded-lg border border-card-border bg-canvas p-4">
          {note.semester && <p className="text-caption text-taupe">학기 {note.semester}</p>}
          <NotePreview body={note.body} label="노트 본문" />
        </section>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-lg border border-card-border bg-canvas p-4">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="note-semester" className="text-body-sm-medium text-mocha">
                학기
              </label>
              <Input
                id="note-semester"
                value={draft.semester}
                maxLength={7}
                placeholder="예: 2026-1"
                className="w-32"
                onChange={(e) => setDraft((d) => ({ ...d, semester: e.target.value }))}
              />
              <span className="text-caption text-taupe">비워 두면 학기 없음</span>
              <div className="ml-auto flex flex-wrap items-center gap-1">
                {/* Editing helpers only while editing, as on 정보 (운하 2026-12-15).
                    편집 도구는 편집할 때만, 정보와 같이 (운하 2026-12-15). */}
                {!preview && (
                  <>
                    <Button variant="ghost" size="sm" aria-label="소제목 넣기" onClick={() => mark(NOTE_HEADING_MARK)}>
                      <Heading2 aria-hidden />
                      소제목
                    </Button>
                    <Button variant="ghost" size="sm" aria-label="목록 넣기" onClick={() => mark(LIST_MARK)}>
                      <List aria-hidden />
                      목록
                    </Button>
                  </>
                )}
              <div className="flex gap-1" role="group" aria-label="보기 방식">
                <Button
                  variant={preview ? "ghost" : "secondary"}
                  size="sm"
                  aria-pressed={!preview}
                  onClick={() => setPreview(false)}
                >
                  편집
                </Button>
                <Button
                  variant={preview ? "secondary" : "ghost"}
                  size="sm"
                  aria-pressed={preview}
                  onClick={() => setPreview(true)}
                >
                  미리보기
                </Button>
              </div>
              </div>
            </div>
            {preview ? (
              <NotePreview body={draft.body} label="미리보기" />
            ) : (
              <textarea
                ref={bodyRef}
                aria-label="노트 본문"
                value={draft.body}
                maxLength={MAX_NOTE_CHARS}
                spellCheck={false}
                className="max-h-[70dvh] min-h-80 w-full resize-none overflow-y-auto rounded-md border border-hairline bg-canvas px-3 py-2 text-body-sm leading-relaxed text-ink"
                onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
              />
            )}
            <p className="self-end text-caption text-taupe">
              {draft.body.length.toLocaleString()} / {MAX_NOTE_CHARS.toLocaleString()}자
            </p>
          </section>

          <div className="flex items-center gap-2">
            <Button disabled={!dirty || saving || !draft.body.trim()} onClick={() => void handleSave()}>
              {saving ? "저장 중…" : "저장"}
            </Button>
            {/* Unsaved edits get the 정보 page's amber dot (운하 2026-12-15).
                저장 안 된 고침은 정보 페이지의 주황 점으로 (운하 2026-12-15). */}
            {dirty && (
              <span className="flex items-center gap-1.5 text-caption text-espresso">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-[#D08A2E]" />
                저장하지 않은 고침이 있습니다
              </span>
            )}
          </div>
          {message && (
            <p role="alert" className="text-body-sm text-semantic-error">
              {message}
            </p>
          )}
        </>
      )}

      <NoteHistory
        canRestore={note.can_restore}
        canHide={note.can_hide}
        canSeeHidden={note.can_see_hidden}
        listVersions={listVersions}
        getVersion={getVersion}
        setHidden={setHidden}
        onRestore={async (id) => {
          const result = await restore(id);
          if (result.ok) adopt(result.note);
          return result;
        }}
      />
    </div>
  );
}
