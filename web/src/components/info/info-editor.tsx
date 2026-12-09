"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Plus, Trash2 } from "lucide-react";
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
        <p>연락처·계좌번호 같은 개인정보는 적지 마세요.</p>
        <p className="text-ink">
          {info.saved_at
            ? `마지막 저장: ${formatSaved(info.saved_at)} · ${info.saved_by_name ?? "알 수 없음"}`
            : "아직 저장된 판이 없습니다."}
          {status && ` · ${status}`}
        </p>
      </PageHeader>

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
              <label
                htmlFor={`info-field-${field.key}`}
                className="w-full shrink-0 text-body-sm-medium text-ink sm:w-32"
              >
                {field.title}
              </label>
            ) : (
              <Input
                aria-label={`항목 ${i + 1} 이름`}
                value={field.title}
                maxLength={40}
                placeholder="항목 이름"
                className="w-full shrink-0 sm:w-32"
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
              <span aria-hidden className="hidden size-8 shrink-0 sm:block" />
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
        <label htmlFor="info-extra" className="text-body-sm-medium text-mocha">
          추가 정보
        </label>
        <p id="info-extra-hint" className="text-body-sm text-taupe">
          {EXTRA_HINT}
        </p>
        <textarea
          id="info-extra"
          value={form.extra}
          maxLength={MAX_EXTRA_CHARS}
          rows={8}
          aria-describedby="info-extra-hint"
          className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-body-sm text-ink"
          onChange={(e) => setForm((f) => ({ ...f, extra: e.target.value }))}
        />
        <p className="self-end text-caption text-taupe">
          {form.extra.length.toLocaleString()} / {MAX_EXTRA_CHARS.toLocaleString()}자
        </p>
      </section>

      <div className="flex items-center gap-2">
        <Button disabled={!dirty || saving} onClick={() => void handleSave()}>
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
