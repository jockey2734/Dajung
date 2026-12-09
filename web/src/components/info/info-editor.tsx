"use client";

import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Plus,
  Trash2,
} from "lucide-react";
import { InfoHistory } from "@/components/info/info-history";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatSaved, useInfo } from "@/lib/use-info";
import type { IndexStatus, InfoOut } from "@/types/info";

const MAX_SECTIONS = 20;

const STATUS_TEXT: Record<IndexStatus, string> = {
  pending: "답변 반영 중…",
  done: "답변에 반영됨",
  failed: "반영 실패 — 운영자에게 알려 주세요",
};

// origin = the saved title and body this section started from (null = added in
// this edit), so a row can show it has unsaved changes.
// origin = 이 섹션이 시작한 저장본 제목·본문 (null = 이번 편집에서 추가), 행에 안
// 저장한 고침이 있는지 보여 주는 데 쓴다.
type Draft = {
  key: number;
  title: string;
  body: string;
  origin: { title: string; body: string } | null;
};
type Base = { id: string | null; content: string };

let lastKey = 0;
const newKey = () => ++lastKey;

// What a save would send, normalized like the server (title spaces, body ends).
// 저장하면 보낼 내용. 서버처럼 다듬는다 (제목 공백, 본문 앞뒤).
function contentOf(sections: { title: string; body: string }[]): string {
  return JSON.stringify(sections.map((s) => [s.title.split(/\s+/).join(" ").trim(), s.body.trim()]));
}

function isChanged(s: Draft): boolean {
  return s.origin === null || contentOf([s]) !== contentOf([s.origin]);
}

// A collapsed row shows the section's first non-empty line, so the page reads as
// a short list; the full text opens on click.
// 접힌 행은 첫 줄(빈 줄 제외)만 보여 페이지가 짧은 목록으로 읽힌다. 전체는 클릭하면 열린다.
export function summaryOf(body: string): string {
  return (
    body
      .split("\n")
      .map((line) => line.replace(/^[-*#>\s]+/, "").trim())
      .find((line) => line.length > 0) ?? ""
  );
}

function fromInfo(info: InfoOut): { draft: Draft[]; base: Base } {
  return {
    draft: info.sections.map((s) => ({
      key: newKey(),
      title: s.title,
      body: s.body,
      origin: { title: s.title, body: s.body },
    })),
    base: { id: info.version_id, content: contentOf(info.sections) },
  };
}

export function InfoEditor() {
  const { info, loading, error, pollStopped, save, listVersions, getVersion, restore } = useInfo();
  const [draft, setDraft] = useState<Draft[]>([]);
  const [base, setBase] = useState<Base | null>(null);
  const [syncedKey, setSyncedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Keys of the sections opened for editing; every section starts collapsed.
  // 편집하려고 연 섹션의 키. 모든 섹션은 접힌 채로 시작한다.
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());

  const dirty = base !== null && contentOf(draft) !== base.content;

  // Take a newly loaded version unless the user is mid-edit; an edit keeps its own
  // base, so a save after someone else's version becomes a 409, not an overwrite.
  // 편집 중이 아니면 새로 읽은 판을 받는다. 편집 중이면 시작한 판을 지켜, 다른 사람의
  // 판 뒤의 저장이 덮어쓰기가 아니라 409가 된다.
  const infoKey = info ? (info.version_id ?? "none") : null;
  if (info && infoKey !== syncedKey && !dirty) {
    const next = fromInfo(info);
    setSyncedKey(infoKey);
    setDraft(next.draft);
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
    setDraft(fresh.draft);
    setBase(fresh.base);
  }

  function toggle(key: number) {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function addSection() {
    const key = newKey();
    setDraft((d) => [...d, { key, title: "", body: "", origin: null }]);
    setOpen((current) => new Set(current).add(key));
  }

  function edit(key: number, field: "title" | "body", value: string) {
    setDraft((d) => d.map((s) => (s.key === key ? { ...s, [field]: value } : s)));
  }

  function move(index: number, delta: -1 | 1) {
    setDraft((d) => {
      const target = index + delta;
      if (target < 0 || target >= d.length) return d;
      const next = [...d];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    try {
      const result = await save(
        base?.id ?? null,
        draft.map((s) => ({ title: s.title, body: s.body })),
      );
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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
      <PageHeader icon={ClipboardList} title="현재 정보">
        <p>
          회비·쓰는 플랫폼·집행부 결정처럼 지금 기준의 동아리 정보입니다. 저장하면 잠시 뒤
          다정 AI의 답에 반영됩니다.
        </p>
        <p>연락처·계좌번호 같은 개인정보는 적지 마세요.</p>
        <p className="text-ink">
          {info.saved_at
            ? `마지막 저장: ${formatSaved(info.saved_at)} · ${info.saved_by_name ?? "알 수 없음"}`
            : "아직 저장된 판이 없습니다."}
          {status && ` · ${status}`}
        </p>
      </PageHeader>

      {draft.map((s, i) => {
        const changed = isChanged(s);
        return (
          <section
            key={s.key}
            aria-label={`섹션 ${i + 1}`}
            className={cn(
              "flex flex-col gap-2 rounded-lg border border-card-border bg-surface",
              // A collapsed row is all button, so its padding is clickable too.
              // 접힌 행은 전체가 버튼이라 여백도 눌린다.
              open.has(s.key) ? "p-4" : "p-0",
            )}
          >
            {open.has(s.key) ? (
              <>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`섹션 ${i + 1} 접기`}
                    aria-expanded
                    onClick={() => toggle(s.key)}
                  >
                    <ChevronUp className="size-4" />
                  </Button>
                  <Input
                    aria-label={`섹션 ${i + 1} 제목`}
                    value={s.title}
                    maxLength={40}
                    placeholder="섹션 제목"
                    onChange={(e) => edit(s.key, "title", e.target.value)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`섹션 ${i + 1} 위로`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`섹션 ${i + 1} 아래로`}
                    disabled={i === draft.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`섹션 ${i + 1} 삭제`}
                    onClick={() => setDraft((d) => d.filter((x) => x.key !== s.key))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
                <textarea
                  aria-label={`섹션 ${i + 1} 내용`}
                  value={s.body}
                  maxLength={4000}
                  rows={5}
                  className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-body-sm text-ink"
                  onChange={(e) => edit(s.key, "body", e.target.value)}
                />
              </>
            ) : (
              <button
                type="button"
                aria-expanded={false}
                onClick={() => toggle(s.key)}
                className="flex w-full min-w-0 items-center gap-3 rounded-lg px-4 py-3 text-left hover:bg-primary-soft/40"
              >
                <span className="w-28 shrink-0 truncate text-body-sm-medium text-ink">
                  {s.title || "제목 없음"}
                </span>
                <span className="min-w-0 flex-1 truncate text-body-sm text-mocha">
                  {summaryOf(s.body) || "내용 없음"}
                </span>
                {changed && (
                  <span className="shrink-0 rounded-sm bg-primary-soft px-1.5 py-0.5 text-micro text-primary">
                    고침
                  </span>
                )}
                <ChevronDown aria-hidden className="size-4 shrink-0 text-taupe" />
              </button>
            )}
          </section>
        );
      })}

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          disabled={draft.length >= MAX_SECTIONS}
          onClick={addSection}
        >
          <Plus className="size-4" />
          섹션 추가
        </Button>
        <Button
          variant="ghost"
          disabled={draft.length === 0}
          onClick={() =>
            setOpen(open.size === draft.length ? new Set() : new Set(draft.map((s) => s.key)))
          }
        >
          {draft.length > 0 && open.size === draft.length ? "모두 접기" : "모두 펼치기"}
        </Button>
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
