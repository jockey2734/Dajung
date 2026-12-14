"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ClipboardList, Heading3, List, Plus, ShieldAlert, Trash2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { InfoHistory } from "@/components/info/info-history";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_SECTIONS,
  formFromSections,
  newFieldKey,
  sectionsFromForm,
  type InfoForm,
} from "@/lib/info-form";
import { HEADING_MARK, LIST_MARK, markLines } from "@/lib/info-markdown";
import { cn } from "@/lib/utils";
import { formatSaved, useInfo } from "@/lib/use-info";
import type { IndexStatus, InfoOut } from "@/types/info";

// A one-line answer stays short; the free box takes anything longer.
// 한 줄 답은 짧게. 긴 내용은 자유 칸에.
const MAX_FIELD_CHARS = 200;
const MAX_EXTRA_CHARS = 4000;
const EXTRA_HINT = "다정 AI가 추가로 알아야 할 정보가 있으면 입력해 주세요.";
// Example answers for the fixed fields; an added field just asks for one line.
// 고정 항목의 예시 답. 더한 항목은 한 줄만 청한다.
const FIELD_EXAMPLES: Record<string, string> = {
  회비: "예: 학기 3만 원",
  "쓰는 플랫폼": "예: Teams, 구글 시트",
};

const STATUS_TEXT: Record<IndexStatus, string> = {
  pending: "답변 반영 중…",
  done: "답변에 반영됨",
  failed: "반영 실패 — 운영자에게 알려 주세요",
};

type Base = { id: string | null; content: string };

// What a save would send, normalized like the server (title spaces, body ends).
// The base is the saved version seen through the form, so an old multi-line
// version that the form rearranges does not count as an unsaved change.
// 저장하면 보낼 내용. 서버처럼 다듬는다 (제목 공백, 본문 앞뒤). 기준은 폼을 거친
// 저장본이라, 폼이 다시 배치한 예전 여러 줄 판을 안 저장한 고침으로 치지 않는다.
function contentOf(form: InfoForm): string {
  return JSON.stringify(
    sectionsFromForm(form).map((s) => [s.title.split(/\s+/).join(" ").trim(), s.body.trim()]),
  );
}

function fromInfo(info: InfoOut): { form: InfoForm; base: Base } {
  const form = formFromSections(info.sections);
  return { form, base: { id: info.version_id, content: contentOf(form) } };
}

export function InfoEditor() {
  const { info, loading, error, pollStopped, save, listVersions, getVersion, restore } = useInfo();
  const [form, setForm] = useState<InfoForm>({ fields: [], extra: "" });
  const [base, setBase] = useState<Base | null>(null);
  const [syncedKey, setSyncedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // The free box opens rendered; 편집 switches to the textarea (운하 2026-12-13).
  // 추가 정보는 그려진 미리보기로 연다. 편집을 누르면 입력칸 (운하 2026-12-13).
  const [preview, setPreview] = useState(true);
  const extraRef = useRef<HTMLTextAreaElement>(null);

  const dirty = base !== null && contentOf(form) !== base.content;

  // Take a newly loaded version unless the user is mid-edit; an edit keeps its own
  // base, so a save after someone else's version becomes a 409, not an overwrite.
  // 편집 중이 아니면 새로 읽은 판을 받는다. 편집 중이면 시작한 판을 지켜, 다른 사람의
  // 판 뒤의 저장이 덮어쓰기가 아니라 409가 된다.
  const infoKey = info ? (info.version_id ?? "none") : null;
  if (info && infoKey !== syncedKey && !dirty) {
    const next = fromInfo(info);
    setSyncedKey(infoKey);
    setForm(next.form);
    setBase(next.base);
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function adopt(next: InfoOut) {
    const fresh = fromInfo(next);
    setSyncedKey(next.version_id ?? "none");
    setForm(fresh.form);
    setBase(fresh.base);
  }

  function editField(key: number, change: { title?: string; value?: string }) {
    setForm((f) => ({
      ...f,
      fields: f.fields.map((field) => (field.key === key ? { ...field, ...change } : field)),
    }));
  }

  function addField() {
    setForm((f) => ({
      ...f,
      fields: [...f.fields, { key: newFieldKey(), title: "", value: "", fixed: false }],
    }));
  }

  function removeField(key: number) {
    setForm((f) => ({ ...f, fields: f.fields.filter((field) => field.key !== key) }));
  }

  // Mark the lines under the cursor, then put the cursor back after the change without
  // moving the page or the box (운하 2026-12-15: 소제목·목록 made the page jump).
  // 커서가 있는 줄에 표시를 붙이고, 바뀐 뒤 커서를 다시 둔다. 페이지와 입력칸은 그대로
  // (운하 2026-12-15: 소제목·목록을 누르면 화면이 튀었다).
  function mark(prefix: string) {
    const box = extraRef.current;
    if (!box) return;
    const next = markLines(form.extra, box.selectionStart, box.selectionEnd, prefix);
    if (next.text.length > MAX_EXTRA_CHARS) return;
    const boxTop = box.scrollTop;
    const pageTop = window.scrollY;
    setForm((f) => ({ ...f, extra: next.text }));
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
    const box = extraRef.current;
    if (!box || preview) return;
    const pageTop = window.scrollY;
    const boxTop = box.scrollTop;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + 2}px`;
    box.scrollTop = boxTop;
    if (window.scrollY !== pageTop) window.scrollTo({ top: pageTop });
  }, [form.extra, preview]);

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    try {
      const result = await save(base?.id ?? null, sectionsFromForm(form));
      if (result.ok) adopt(result.info);
      else setMessage(result.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="p-6 text-body-sm text-taupe">불러오는 중…</p>;
  if (error || !info) {
    return (
      <p role="alert" className="p-6 text-body-sm text-semantic-error">
        {error ?? "현재 정보를 불러오지 못했습니다."}
      </p>
    );
  }

  const status =
    info.index_status === null
      ? null
      : pollStopped
        ? "반영 확인이 늦어지고 있습니다 — 잠시 뒤 새로고침하세요."
        : STATUS_TEXT[info.index_status];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <PageHeader icon={ClipboardList} title="현재 정보">
        <p>
          회비·쓰는 플랫폼처럼 지금 기준의 동아리 정보입니다. 짧은 답은 한 줄로, 그 밖의
          내용은 아래 추가 정보 칸에 적어 주세요. 저장하면 잠시 뒤 다정 AI의 답에 반영됩니다.
        </p>
      </PageHeader>

      {/* Pulled out of the header so nobody misses it (운하 2026-12-13).
          놓치지 않게 머리말에서 꺼냈다 (운하 2026-12-13). */}
      <p
        role="note"
        className="flex items-start gap-2 rounded-lg border border-[#E8C48A] bg-[#FBF1DF] px-4 py-2.5 text-body-sm text-[#9A5B13]"
      >
        <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        연락처·계좌번호 같은 개인정보는 적지 마세요.
      </p>

      <section
        aria-label="기본 정보"
        className="flex flex-col gap-3 rounded-lg border border-card-border bg-canvas p-4"
      >
        <h2 className="text-body-sm-medium text-mocha">짧게 한 줄로</h2>
        {form.fields.map((field, i) => (
          // Phones put the label on its own line so the answer box gets the full width.
          // 휴대폰은 이름을 한 줄에 따로 두어 내용 칸이 폭을 다 쓰게 한다.
          <div key={field.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap">
            {field.fixed ? (
              // Same box as an added field's name input, so every name lines up.
              // 더한 항목의 이름 칸과 같은 상자라 모든 이름이 나란히 선다.
              <label
                htmlFor={`info-field-${field.key}`}
                className="flex h-8 w-full shrink-0 items-center rounded-md border border-transparent bg-primary-soft/60 px-2.5 text-sm font-medium text-ink sm:w-32"
              >
                {field.title}
              </label>
            ) : (
              <Input
                aria-label={`항목 ${i + 1} 이름`}
                value={field.title}
                maxLength={40}
                placeholder="항목 이름"
                className="w-full shrink-0 font-medium sm:w-32"
                onChange={(e) => editField(field.key, { title: e.target.value })}
              />
            )}
            <Input
              id={`info-field-${field.key}`}
              aria-label={field.fixed ? field.title : `항목 ${i + 1} 내용`}
              value={field.value}
              maxLength={MAX_FIELD_CHARS}
              placeholder={FIELD_EXAMPLES[field.title] ?? "한 줄로"}
              className="min-w-0 flex-1 basis-0"
              onChange={(e) => editField(field.key, { value: e.target.value })}
            />
            {field.fixed ? (
              // Same width as the icon-sm delete button, so every answer box ends in line.
              // icon-sm 삭제 버튼과 같은 폭이라 모든 내용 칸 끝이 맞는다.
              <span aria-hidden className="hidden size-7 shrink-0 sm:block" />
            ) : (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`항목 ${i + 1} 삭제`}
                className="shrink-0 text-taupe hover:text-semantic-error"
                onClick={() => removeField(field.key)}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </div>
        ))}
        <div>
          <Button
            variant="ghost"
            size="sm"
            // One section is kept for the free box.
            // 섹션 하나는 자유 칸 몫으로 남긴다.
            disabled={form.fields.length >= MAX_SECTIONS - 1}
            onClick={addField}
          >
            <Plus className="size-4" />
            항목 추가
          </Button>
        </div>
      </section>

      <section
        aria-label="추가 정보"
        className="flex flex-col gap-2 rounded-lg border border-card-border bg-canvas p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="info-extra" className="text-body-sm-medium text-mocha">
            추가 정보
          </label>
          <div className="flex flex-wrap items-center gap-1">
            {/* Editing helpers only while editing (운하 2026-12-15).
                편집 도구는 편집할 때만 (운하 2026-12-15). */}
            {!preview && (
              <>
                <Button variant="ghost" size="sm" aria-label="소제목 넣기" onClick={() => mark(HEADING_MARK)}>
                  <Heading3 aria-hidden />
                  소제목
                </Button>
                <Button variant="ghost" size="sm" aria-label="목록 넣기" onClick={() => mark(LIST_MARK)}>
                  <List aria-hidden />
                  목록
                </Button>
              </>
            )}
            <div role="group" aria-label="보기 방식" className="ml-1 flex rounded-md border border-hairline p-0.5">
              {[
                { on: !preview, label: "편집", next: false },
                { on: preview, label: "미리보기", next: true },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={option.on}
                  onClick={() => setPreview(option.next)}
                  className={cn(
                    "h-6 rounded-[5px] px-2.5 text-[0.8rem] transition-colors",
                    option.on ? "bg-primary text-primary-foreground" : "text-taupe hover:text-ink",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p id="info-extra-hint" className="text-body-sm text-taupe">
          {EXTRA_HINT}
        </p>
        {preview ? (
          <div
            role="region"
            aria-label="추가 정보 미리보기"
            className="min-h-[12.5rem] rounded-md border border-hairline-soft bg-surface-soft px-4 py-3"
          >
            {form.extra.trim() ? (
              <div className="markdown-content text-body-sm text-ink">
                <ReactMarkdown>{form.extra}</ReactMarkdown>
              </div>
            ) : (
              <p className="text-body-sm text-taupe">아직 적은 내용이 없습니다.</p>
            )}
          </div>
        ) : (
          <textarea
            id="info-extra"
            ref={extraRef}
            value={form.extra}
            maxLength={MAX_EXTRA_CHARS}
            rows={8}
            aria-describedby="info-extra-hint"
            placeholder={"### 소제목\n- 목록 한 줄"}
            className="max-h-[70vh] min-h-80 w-full resize-none overflow-y-auto rounded-md border border-hairline bg-canvas px-3 py-2 text-body-sm text-ink placeholder:text-taupe/70"
            onChange={(e) => setForm((f) => ({ ...f, extra: e.target.value }))}
          />
        )}
        <p className="self-end text-caption text-taupe">
          {form.extra.length.toLocaleString()} / {MAX_EXTRA_CHARS.toLocaleString()}자
        </p>
      </section>

      {/* Save status on the left, 저장 on the right (운하 2026-12-13).
          왼쪽 저장 상태, 오른쪽 저장 (운하 2026-12-13). */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p aria-live="polite" className="flex items-center gap-2 text-body-sm text-mocha">
          <span
            aria-hidden
            className={cn(
              "size-2 shrink-0 rounded-full",
              dirty
                ? "bg-[#D08A2E]"
                : info.index_status === "failed"
                  ? "bg-semantic-error"
                  : info.index_status === "pending"
                    ? "bg-taupe"
                    : "bg-tea-green",
            )}
          />
          {dirty ? (
            "저장되지 않은 변경사항이 있습니다"
          ) : (
            <span>
              {info.saved_at
                ? `마지막 저장: ${formatSaved(info.saved_at)} · ${info.saved_by_name ?? "알 수 없음"}`
                : "아직 저장된 판이 없습니다."}
              {status && ` · ${status}`}
            </span>
          )}
        </p>
        <Button className="self-end sm:self-auto" disabled={!dirty || saving} onClick={() => void handleSave()}>
          {saving ? "저장 중…" : "저장"}
        </Button>
      </div>
      {message && (
        <p role="alert" className="text-body-sm text-semantic-error">
          {message}
        </p>
      )}

      <InfoHistory
        canRestore={info.can_restore}
        listVersions={listVersions}
        getVersion={getVersion}
        onRestore={async (id) => {
          const result = await restore(id);
          if (result.ok) adopt(result.info);
          return result;
        }}
      />
    </div>
  );
}
