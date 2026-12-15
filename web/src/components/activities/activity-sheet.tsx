"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formProblem } from "@/lib/activities";
import { cn } from "@/lib/utils";
import {
  ACTIVITY_KINDS,
  MAX_TASTES,
  MAX_TEAS,
  TASTE_GROUPS,
  TEA_FAMILIES,
  type Activity,
  type ActivityIn,
  type ActivityKind,
  type ActivityTeaIn,
  type Taste,
  type TeaFamily,
} from "@/types/activities";

type PantryPick = { id: string; name: string; kind: string };

const FIELD = "h-9 w-full rounded-md border border-input bg-canvas px-3 text-body-sm text-ink";
const LABEL = "text-caption font-medium text-mocha";

function blank(): ActivityIn {
  return {
    start_date: "",
    end_date: null,
    kind: "티파티",
    title: "",
    place: null,
    attendees: null,
    note: null,
    tastes: [],
    teas: [],
  };
}

function fromActivity(activity: Activity): ActivityIn {
  return {
    start_date: activity.start_date,
    end_date: activity.end_date,
    kind: activity.kind,
    title: activity.title,
    place: activity.place,
    attendees: activity.attendees,
    note: activity.note,
    tastes: [...activity.tastes],
    // A tea that left 찻장 keeps only its name.
    // 찻장에서 빠진 차는 이름만 남긴다.
    teas: activity.teas.map(({ pantry_item_id, name, family, in_pantry }) => ({
      pantry_item_id: in_pantry ? pantry_item_id : null,
      name,
      family,
    })),
  };
}

// 찻장 kinds → a first guess at the family; 집행부 can change it.
// 찻장 종류로 계열을 먼저 짐작한다. 집행부가 바꿀 수 있다.
function guessFamily(kind: string): TeaFamily {
  return kind === "coffee" ? "커피" : "기타";
}

function Part({ step, title, children }: { step: number; title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="flex items-baseline gap-2 font-heading text-lg font-bold text-ink">
        <span className="text-caption font-sans font-medium tabular-nums text-primary">{step}</span>
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

// The 집행부 entry sheet (운하 spec, 2026-12-15): one sheet in three parts — when and
// what, the teas served, taste and note. On phones it rises from the bottom.
// 집행부 입력 시트 (운하 설계, 2026-12-15): 한 장에 세 부분 — 언제·무엇, 나온 차, 맛·향과
// 메모. 휴대폰에서는 아래에서 올라온다.
export function ActivitySheet({
  open,
  activity,
  onClose,
  onSave,
}: {
  open: boolean;
  // null = a new record.
  // null = 새 기록.
  activity: Activity | null;
  onClose: () => void;
  onSave: (body: ActivityIn) => Promise<void>;
}) {
  const [form, setForm] = useState<ActivityIn>(blank);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pantry, setPantry] = useState<PantryPick[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    setForm(activity ? fromActivity(activity) : blank());
    setError(null);
    setQuery("");
    let ignore = false;
    // 찻장 is only a picker here: reading it never changes stock (ADR-039).
    // 여기서 찻장은 고르기만 한다. 읽어도 재고는 바뀌지 않는다 (ADR-039).
    fetch("/api/pantry")
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((body: { items?: PantryPick[] }) => {
        if (!ignore) setPantry(body.items ?? []);
      })
      .catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, [open, activity]);

  const set = <K extends keyof ActivityIn>(key: K, value: ActivityIn[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const setTea = (index: number, patch: Partial<ActivityTeaIn>) =>
    set(
      "teas",
      form.teas.map((tea, i) => (i === index ? { ...tea, ...patch } : tea)),
    );

  const moveTea = (index: number, by: -1 | 1) => {
    const next = [...form.teas];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    set("teas", next);
  };

  const addTea = (tea: ActivityTeaIn) => {
    if (form.teas.length >= MAX_TEAS) return;
    set("teas", [...form.teas, tea]);
    setQuery("");
  };

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return pantry.filter((item) => item.name.toLowerCase().includes(q)).slice(0, 6);
  }, [pantry, query]);

  const toggleTaste = (taste: Taste) =>
    set(
      "tastes",
      form.tastes.includes(taste) ? form.tastes.filter((t) => t !== taste) : [...form.tastes, taste],
    );

  const submit = async () => {
    const body: ActivityIn = {
      ...form,
      title: form.title.trim(),
      place: form.place?.trim() || null,
      note: form.note?.trim() || null,
      end_date: form.end_date || null,
      teas: form.teas.map((tea) => ({ ...tea, name: tea.name.trim() })),
    };
    const problem = formProblem(body);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(body);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const full = form.teas.length >= MAX_TEAS;
  const tastesFull = form.tastes.length >= MAX_TASTES;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90dvh] scroll-pt-28 gap-0 overflow-y-auto overscroll-contain p-0 sm:max-w-xl max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none">
        <DialogHeader className="sticky top-0 z-10 border-b border-hairline bg-popover px-5 pt-5 pr-12 pb-3">
          <DialogTitle className="font-heading text-xl">{activity ? "활동 기록 고치기" : "새 활동 기록"}</DialogTitle>
          <DialogDescription className="text-mocha">저장하면 모두에게 바로 보입니다. 이름은 적지 않습니다.</DialogDescription>
          {/* Its own close button: the stock one scrolls away under this sticky header.
              자체 닫기 버튼: 기본 버튼은 이 고정 머리 아래로 스크롤되어 사라진다. */}
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="닫기" disabled={saving} className="absolute top-3 right-3">
              <X aria-hidden="true" />
            </Button>
          </DialogClose>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="space-y-7 px-5 pt-5 pb-5"
        >
          <Part step={1} title="언제·무엇">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className={LABEL}>날짜</span>
                <input
                  type="date"
                  required
                  value={form.start_date}
                  onChange={(e) => set("start_date", e.target.value)}
                  className={FIELD}
                />
              </label>
              <label className="space-y-1">
                <span className={LABEL}>끝나는 날 (여러 날일 때)</span>
                <input
                  type="date"
                  value={form.end_date ?? ""}
                  min={form.start_date || undefined}
                  onChange={(e) => set("end_date", e.target.value || null)}
                  className={FIELD}
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className={LABEL}>종류</span>
              <select
                value={form.kind}
                onChange={(e) => set("kind", e.target.value as ActivityKind)}
                className={FIELD}
              >
                {ACTIVITY_KINDS.map((kind) => (
                  <option key={kind}>{kind}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className={LABEL}>제목</span>
              <Input
                value={form.title}
                maxLength={60}
                autoComplete="off"
                placeholder="예: 기말 티파티…"
                onChange={(e) => set("title", e.target.value)}
              />
            </label>
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <label className="space-y-1">
                <span className={LABEL}>장소</span>
                <Input
                  value={form.place ?? ""}
                  maxLength={60}
                  autoComplete="off"
                  onChange={(e) => set("place", e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className={LABEL}>인원</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={300}
                  value={form.attendees ?? ""}
                  onChange={(e) => set("attendees", e.target.value === "" ? null : Number(e.target.value))}
                />
              </label>
            </div>
          </Part>

          <Part step={2} title="나온 차">
            {form.teas.length > 0 && (
              <ol className="space-y-2">
                {form.teas.map((tea, index) => (
                  <li key={index} className="flex items-center gap-1.5">
                    <span className="w-4 shrink-0 text-right text-caption tabular-nums text-mocha">{index + 1}</span>
                    <Input
                      aria-label={`${index + 1}번째 차 이름`}
                      value={tea.name}
                      maxLength={100}
                      autoComplete="off"
                      // A typed name is no longer the 찻장 item it came from.
                      // 이름을 고치면 더는 그 찻장 품목이 아니다.
                      onChange={(e) => setTea(index, { name: e.target.value, pantry_item_id: null })}
                      className="min-w-0 flex-1"
                    />
                    <select
                      aria-label={`${index + 1}번째 차 계열`}
                      value={tea.family}
                      onChange={(e) => setTea(index, { family: e.target.value as TeaFamily })}
                      className={cn(FIELD, "w-[5.5rem] shrink-0 px-2")}
                    >
                      {TEA_FAMILIES.map((family) => (
                        <option key={family}>{family}</option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${index + 1}번째 차 위로`}
                      disabled={index === 0}
                      onClick={() => moveTea(index, -1)}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${index + 1}번째 차 아래로`}
                      disabled={index === form.teas.length - 1}
                      onClick={() => moveTea(index, 1)}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${index + 1}번째 차 빼기`}
                      onClick={() => set("teas", form.teas.filter((_, i) => i !== index))}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mocha" />
              <Input
                aria-label="찻장에서 찾기"
                placeholder={full ? "차는 더 넣을 수 없습니다" : "찻장에서 찾기…"}
                value={query}
                disabled={full}
                autoComplete="off"
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            {matches.length > 0 && (
              <ul aria-label="찻장 검색 결과" className="flex flex-wrap gap-1.5">
                {matches.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => addTea({ pantry_item_id: item.id, name: item.name, family: guessFamily(item.kind) })}
                      className="rounded-full border border-hairline-strong bg-canvas px-2.5 py-0.5 text-body-sm text-ink hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      + {item.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={full}
              onClick={() => addTea({ pantry_item_id: null, name: query.trim(), family: "기타" })}
            >
              <Plus aria-hidden="true" />
              직접 적기
            </Button>
          </Part>

          <Part step={3} title="맛·향과 메모">
            {TASTE_GROUPS.map((group) => (
              <div key={group.label} role="group" aria-label={group.label} className="flex flex-wrap items-center gap-1.5">
                <span className="w-8 shrink-0 text-caption text-mocha">{group.label}</span>
                {group.words.map((word) => {
                  const on = form.tastes.includes(word);
                  return (
                    <button
                      key={word}
                      type="button"
                      aria-pressed={on}
                      disabled={!on && tastesFull}
                      onClick={() => toggleTaste(word)}
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-body-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-45",
                        on
                          ? "border-primary bg-primary text-on-primary"
                          : "border-hairline-strong bg-canvas text-ink hover:border-primary",
                      )}
                    >
                      {word}
                    </button>
                  );
                })}
              </div>
            ))}
            <label className="block space-y-1">
              <span className={LABEL}>메모</span>
              <textarea
                value={form.note ?? ""}
                maxLength={2000}
                rows={4}
                onChange={(e) => set("note", e.target.value)}
                className="w-full rounded-md border border-input bg-canvas px-3 py-2 text-body-sm text-ink"
              />
            </label>
          </Part>

          {error && (
            <p role="alert" className="rounded-md bg-semantic-error-soft px-3 py-2 text-body-sm text-semantic-error">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
              취소
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "저장하는 중…" : "저장"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
