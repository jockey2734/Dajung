"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { InfoHistory } from "@/components/info/info-history";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatSaved, useInfo } from "@/lib/use-info";
import type { IndexStatus, InfoOut } from "@/types/info";

const MAX_SECTIONS = 20;

const STATUS_TEXT: Record<IndexStatus, string> = {
  pending: "답변 반영 중…",
  done: "답변에 반영됨",
  failed: "반영 실패 — 운영자에게 알려 주세요",
};

type Draft = { key: number; title: string; body: string };
type Base = { id: string | null; content: string };

let lastKey = 0;
const newKey = () => ++lastKey;

// What a save would send, normalized like the server (title spaces, body ends).
// 저장하면 보낼 내용. 서버처럼 다듬는다 (제목 공백, 본문 앞뒤).
function contentOf(sections: { title: string; body: string }[]): string {
  return JSON.stringify(sections.map((s) => [s.title.split(/\s+/).join(" ").trim(), s.body.trim()]));
}

function fromInfo(info: InfoOut): { draft: Draft[]; base: Base } {
  return {
    draft: info.sections.map((s) => ({ key: newKey(), title: s.title, body: s.body })),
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
      <header className="flex flex-col gap-1">
        <h1 className="text-heading-2 font-semibold text-ink">현재 정보</h1>
        <p className="text-body-sm text-taupe">
          회비·쓰는 플랫폼·집행부 결정처럼 지금 기준의 동아리 정보입니다. 저장하면 잠시 뒤
          다정 AI의 답에 반영됩니다.
        </p>
        <p className="text-body-sm text-taupe">연락처·계좌번호 같은 개인정보는 적지 마세요.</p>
        <p className="text-body-sm text-ink">
          {info.saved_at
            ? `마지막 저장: ${formatSaved(info.saved_at)} · ${info.saved_by_name ?? "알 수 없음"}`
            : "아직 저장된 판이 없습니다."}
          {status && ` · ${status}`}
        </p>
      </header>

      {draft.map((s, i) => (
        <section
          key={s.key}
          aria-label={`섹션 ${i + 1}`}
          className="flex flex-col gap-2 rounded-lg border border-hairline bg-surface p-4"
        >
          <div className="flex items-center gap-1">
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
        </section>
      ))}

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          disabled={draft.length >= MAX_SECTIONS}
          onClick={() => setDraft((d) => [...d, { key: newKey(), title: "", body: "" }])}
        >
          <Plus className="size-4" />
          섹션 추가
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
