"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Ellipsis, Plus, Trash2 } from "lucide-react";
import { GrowingTextarea } from "@/components/minutes/growing-textarea";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Keyed } from "@/lib/minutes";
import { MAX } from "@/lib/minutes";
import { cn } from "@/lib/utils";
import type { MinutesLine } from "@/types/minutes";

/**
 * Rows edited in place, for 회의내용·할 일·그 외. Enter starts the next row, Backspace in an
 * empty row removes it, and pasting several lines makes several rows.
 *
 * 그 자리에서 고치는 줄들. 회의내용·할 일·그 외가 쓴다. Enter는 다음 줄, 빈 줄에서
 * Backspace는 줄 지우기, 여러 줄을 붙여 넣으면 여러 줄이 된다.
 */
export function LineList<T extends MinutesLine>({
  label,
  addLabel,
  rows,
  max,
  make,
  onChange,
  before,
  after,
  boxed = false,
  struck,
}: {
  label: string;
  addLabel: string;
  rows: Keyed<T>[];
  max: number;
  make: (text?: string) => Keyed<T>;
  onChange: (change: (rows: Keyed<T>[]) => Keyed<T>[]) => void;
  before?: (row: Keyed<T>, name: string, set: (fields: Partial<T>) => void) => ReactNode;
  after?: (row: Keyed<T>, name: string, set: (fields: Partial<T>) => void) => ReactNode;
  boxed?: boolean;
  struck?: (row: T) => boolean;
}) {
  const boxes = useRef(new Map<string, HTMLTextAreaElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  // Focus a row once it exists, after Enter, adding or removing.
  // Enter·더하기·지우기 뒤, 줄이 생기고 나서 그 줄에 커서를 둔다.
  useEffect(() => {
    if (focusKey === null) return;
    if (focusKey === "") addButton.current?.focus();
    else boxes.current.get(focusKey)?.focus();
    setFocusKey(null);
  }, [focusKey]);

  const full = rows.length >= max;

  function insert(at: number, texts: string[] = [""]) {
    const fresh = texts.slice(0, max - rows.length).map((text) => make(text));
    if (fresh.length === 0) return;
    onChange((list) => [...list.slice(0, at), ...fresh, ...list.slice(at)]);
    setFocusKey(fresh[fresh.length - 1].key);
  }

  function remove(index: number) {
    const neighbour = rows[index - 1] ?? rows[index + 1];
    const { key } = rows[index];
    onChange((list) => list.filter((row) => row.key !== key));
    setFocusKey(neighbour?.key ?? "");
  }

  function move(index: number, by: -1 | 1) {
    onChange((list) => {
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>, index: number) {
    // Enter that ends a Korean syllable is not a new row.
    // 한글 조합을 끝내는 Enter는 새 줄이 아니다.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (rows[index].text.trim() !== "") insert(index + 1);
    } else if (event.key === "Backspace" && rows[index].text === "") {
      event.preventDefault();
      remove(index);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {rows.length > 0 && (
        <ul aria-label={label} className={cn("flex flex-col", boxed ? "gap-2" : "gap-0.5")}>
          {rows.map((row, index) => {
            const name = `${label} ${index + 1}`;
            const set = (fields: Partial<T>) =>
              onChange((list) => list.map((item) => (item.key === row.key ? { ...item, ...fields } : item)));
            return (
              <li
                key={row.key}
                className={cn(
                  "flex items-start gap-2",
                  boxed
                    ? "rounded-md border border-hairline bg-canvas px-3 py-1.5 focus-within:border-ring"
                    : "rounded-md focus-within:bg-surface",
                )}
              >
                {before?.(row, name, set) ?? (
                  <span aria-hidden className="mt-[17px] size-1.5 shrink-0 rounded-full bg-taupe sm:mt-[13px]" />
                )}
                <div className="flex min-w-0 flex-1 flex-col sm:flex-row sm:flex-wrap sm:items-start sm:gap-x-2">
                  <GrowingTextarea
                    ref={(box) => {
                      if (box) boxes.current.set(row.key, box);
                      else boxes.current.delete(row.key);
                    }}
                    aria-label={name}
                    value={row.text}
                    maxLength={MAX.line}
                    wrapperClassName="flex-1 sm:min-w-48"
                    className={cn(
                      "py-2.5 text-body-sm text-ink sm:py-1",
                      // Written by the draft, not from the memo and not touched yet: lighter.
                      // 초안이 메모 밖에서 쓰고 아직 손대지 않은 줄은 한 단계 옅게.
                      row.by_ai && !row.evidence?.startsWith("memo:") && "text-mocha",
                      struck?.(row) && "text-mocha line-through",
                    )}
                    onChange={(e) => {
                      const text = e.target.value.replace(/\n/g, " ");
                      set({ text, by_ai: false } as Partial<T>);
                    }}
                    onKeyDown={(e) => onKeyDown(e, index)}
                    onPaste={(e) => {
                      const lines = e.clipboardData
                        .getData("text")
                        .split(/\r?\n/)
                        .map((text) => text.replace(/^\s*[-•*·]\s+/, "").trim().slice(0, MAX.line))
                        .filter(Boolean);
                      if (lines.length < 2) return;
                      e.preventDefault();
                      if (row.text.trim() === "") {
                        set({ text: lines[0], by_ai: false } as Partial<T>);
                        insert(index + 1, lines.slice(1));
                      } else insert(index + 1, lines);
                    }}
                  />
                  {after?.(row, name, set)}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${name} 메뉴`}
                      className="shrink-0 text-taupe pointer-coarse:size-11"
                    >
                      <Ellipsis aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-auto">
                    <DropdownMenuItem
                      className="pointer-coarse:min-h-11"
                      disabled={index === 0}
                      onSelect={() => move(index, -1)}
                    >
                      <ArrowUp aria-hidden />
                      위로 옮기기
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="pointer-coarse:min-h-11"
                      disabled={index === rows.length - 1}
                      onSelect={() => move(index, 1)}
                    >
                      <ArrowDown aria-hidden />
                      아래로 옮기기
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="pointer-coarse:min-h-11"
                      variant="destructive"
                      onSelect={() => remove(index)}
                    >
                      <Trash2 aria-hidden />줄 지우기
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        ref={addButton}
        variant="ghost"
        size="sm"
        disabled={full}
        className="self-start text-primary hover:text-primary pointer-coarse:h-11"
        onClick={() => insert(rows.length)}
      >
        <Plus aria-hidden />
        {addLabel}
      </Button>
      {full && <p className="text-caption text-mocha">더는 줄을 더할 수 없어요.</p>}
    </div>
  );
}
