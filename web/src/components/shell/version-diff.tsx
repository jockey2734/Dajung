"use client";

import { useState, type ReactNode } from "react";
import { ChevronsUpDown } from "lucide-react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type DiffLine, foldUnchanged } from "@/lib/line-diff";
import { cn } from "@/lib/utils";

// What changed between a version and the one before it, line by line (운하 brief,
// 2026-12-18). Added lines sit on a soft green fill with +, removed ones are struck
// through on a soft red fill with −; screen readers hear 추가/삭제. Long unchanged runs
// fold into a button.
// 한 판과 바로 앞 판 사이의 바뀐 점, 줄 단위 (운하 브리프, 2026-12-18). 더한 줄은 옅은
// 초록 바탕에 +, 지운 줄은 옅은 빨강 바탕에 취소선과 −. 화면 읽기는 추가/삭제로 듣는다.
// 긴 변하지 않은 구간은 버튼으로 접는다.
export function DiffLines({ lines }: { lines: DiffLine[] }) {
  const chunks = foldUnchanged(lines);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());

  return (
    <ol data-diff-lines="" className="flex flex-col text-body-sm">
      {chunks.flatMap((chunk, index) => {
        if (chunk.kind === "fold" && !opened.has(index)) {
          return [
            <li key={`fold-${index}`}>
              <button
                type="button"
                onClick={() => setOpened((prev) => new Set(prev).add(index))}
                className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-caption text-taupe transition-colors hover:bg-surface hover:text-mocha focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
              >
                <ChevronsUpDown aria-hidden className="size-3.5" />
                변하지 않은 {chunk.lines.length}줄 보기
              </button>
            </li>,
          ];
        }
        return chunk.lines.map((line, lineIndex) => <Line key={`${index}-${lineIndex}`} line={line} />);
      })}
    </ol>
  );
}

const MARKS: Record<DiffLine["type"], { mark: string; spoken: string }> = {
  add: { mark: "+", spoken: "추가: " },
  del: { mark: "−", spoken: "삭제: " },
  same: { mark: "", spoken: "" },
};

function Line({ line }: { line: DiffLine }) {
  const { mark, spoken } = MARKS[line.type];
  return (
    <li
      data-diff={line.type}
      className={cn(
        "grid grid-cols-[1.25rem_minmax(0,1fr)] rounded-sm px-1",
        line.type === "add" && "bg-semantic-success-soft text-ink",
        line.type === "del" && "bg-semantic-error-soft text-mocha",
        line.type === "same" && "text-taupe",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "text-center font-semibold select-none",
          line.type === "add" && "text-semantic-success",
          line.type === "del" && "text-semantic-error",
        )}
      >
        {mark}
      </span>
      <span
        className={cn(
          "py-0.5 break-words whitespace-pre-wrap",
          line.type === "del" && "line-through decoration-semantic-error/60",
        )}
      >
        {spoken && <span className="sr-only">{spoken}</span>}
        {line.text === "" ? " " : line.text}
      </span>
    </li>
  );
}

// 바뀐 점 | 내용 tabs for a past version. With no older version there is nothing to
// compare, so only the content shows, with a short note.
// 지난 판의 바뀐 점 | 내용 탭. 앞 판이 없으면 비교할 것이 없어 내용만 보이고 짧은 안내를 단다.
export function VersionTabs({ changes, content }: { changes: ReactNode | null; content: ReactNode }) {
  if (changes === null) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-caption text-taupe">첫 판이라 비교할 앞 판이 없습니다.</p>
        {content}
      </div>
    );
  }
  return (
    <Tabs defaultValue="changes" className="gap-3">
      <TabsList aria-label="판 보기 방식" className="w-auto self-start">
        <TabsTrigger value="changes">바뀐 점</TabsTrigger>
        <TabsTrigger value="content">내용</TabsTrigger>
      </TabsList>
      <TabsContent value="changes">{changes}</TabsContent>
      <TabsContent value="content">{content}</TabsContent>
    </Tabs>
  );
}
