"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { LineList } from "@/components/minutes/line-list";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DEPARTMENTS, type Draft, MAX, isIsoDate, newLine, newTodo } from "@/lib/minutes";
import { cn } from "@/lib/utils";
import type { MinutesLine } from "@/types/minutes";

const FIELD =
  "h-8 rounded-md border border-hairline bg-canvas px-2 text-caption text-ink outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11";

// The minutes in the club form's order with 할 일 added (plan §5.7). 회의안건 and 출석부 come
// from the settings card and are read here.
// 동아리 양식 순서에 할 일을 더한 회의록 (기획안 §5.7). 회의안건과 출석부는 설정 카드에서 오고
// 여기서는 읽기만 한다.
export function MinutesCard({
  draft,
  edit,
  evidence,
  className,
}: {
  draft: Draft;
  // The chip at the end of a row that leads to its memo lines.
  // 줄 끝에서 메모의 그 줄로 가는 칩.
  evidence: (row: MinutesLine, name: string) => ReactNode;
  edit: (change: (draft: Draft) => Draft) => void;
  className?: string;
}) {
  const { agenda, attendees, body } = draft;
  const done = body.todos.filter((todo) => todo.done).length;

  function setRows<K extends keyof Draft["body"]>(
    key: K,
    change: (rows: Draft["body"][K]) => Draft["body"][K],
  ) {
    edit((d) => ({ ...d, body: { ...d.body, [key]: change(d.body[key]) } }));
  }

  return (
    <section
      aria-labelledby="minutes-body-title"
      className={cn("overflow-hidden rounded-lg border border-card-border bg-canvas", className)}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 border-b border-hairline px-4 py-3 sm:px-5">
        <h2 id="minutes-body-title" className="font-sans text-heading-4 font-semibold text-ink">
          회의록
        </h2>
        <p className="text-caption text-mocha">줄을 눌러 바로 고쳐요. Enter를 누르면 다음 줄이 생겨요.</p>
      </div>

      <Part title="회의안건">
        {agenda.length > 0 ? (
          <ul className="list-disc pl-5 text-body-sm text-ink marker:text-taupe">
            {agenda.map((item, index) => (
              <li key={`${index}-${item}`} className="py-0.5 break-words">
                {item}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>회의 설정에서 안건을 더하면 여기에 보여요.</Empty>
        )}
      </Part>

      <Part title="출석부" note={attendees.length > 0 ? `${attendees.length}명` : undefined}>
        {attendees.length > 0 ? (
          <p className="text-body-sm break-words text-ink">{attendees.map((person) => person.name).join(", ")}</p>
        ) : (
          <Empty>회의 설정에서 참석한 사람을 체크하면 여기에 보여요.</Empty>
        )}
      </Part>

      <Part title="회의내용">
        <LineList
          label="회의내용"
          addLabel="내용 더하기"
          rows={body.content}
          max={MAX.content}
          make={newLine}
          after={evidence}
          onChange={(change) => setRows("content", change)}
        />
      </Part>

      <Part
        title="할 일"
        note={body.todos.length > 0 ? `${body.todos.length}개 가운데 ${done}개 끝남` : undefined}
        tinted
      >
        <LineList
          label="할 일"
          addLabel="할 일 더하기"
          rows={body.todos}
          max={MAX.todos}
          make={newTodo}
          onChange={(change) => setRows("todos", change)}
          boxed
          struck={(todo) => todo.done}
          before={(todo, name, set) => (
            <Checkbox
              aria-label={`${name} 끝남`}
              checked={todo.done}
              onCheckedChange={(checked) => set({ done: checked === true })}
              className="mt-3.5 size-[18px] sm:mt-1.5"
            />
          )}
          after={(todo, name, set) => (
            // On phones the two controls run under the row menu, so they share one line.
            // 휴대폰에서는 두 칸이 줄 메뉴 밑까지 가서 한 줄에 놓인다.
            <div className="flex flex-wrap items-center gap-2 pb-1 max-sm:-mr-9 max-sm:pointer-coarse:-mr-13 sm:pb-0">
              <select
                aria-label={`${name} 맡은 부서`}
                value={todo.department ?? ""}
                className={cn(FIELD, todo.department && "border-transparent bg-primary-soft font-medium text-primary")}
                onChange={(e) => set({ department: e.target.value || null })}
              >
                <option value="">부서</option>
                {/* A department that is not on today's list stays as it was written.
                    지금 목록에 없는 부서도 적힌 그대로 둔다. */}
                {todo.department && !(DEPARTMENTS as readonly string[]).includes(todo.department) && (
                  <option value={todo.department}>{todo.department}</option>
                )}
                {DEPARTMENTS.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </select>
              {todo.due && !isIsoDate(todo.due) ? (
                <span className="inline-flex items-center gap-1 text-caption text-mocha">
                  {todo.due}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`${name} 기한 지우기`}
                    className="pointer-coarse:size-11"
                    onClick={() => set({ due: null })}
                  >
                    <X aria-hidden />
                  </Button>
                </span>
              ) : (
                <Input
                  type="date"
                  aria-label={`${name} 기한`}
                  value={todo.due ?? ""}
                  className={cn(FIELD, "w-36 min-w-32 tabular-nums max-sm:flex-1 md:text-caption", !todo.due && "text-mocha")}
                  onChange={(e) => set({ due: e.target.value || null })}
                />
              )}
              {evidence(todo, name)}
            </div>
          )}
        />
      </Part>

      <Part title="그 외">
        <LineList
          label="그 외"
          addLabel="줄 더하기"
          rows={body.etc}
          max={MAX.etc}
          make={newLine}
          after={evidence}
          onChange={(change) => setRows("etc", change)}
        />
      </Part>
    </section>
  );
}

function Part({
  title,
  note,
  tinted = false,
  children,
}: {
  title: string;
  note?: string;
  tinted?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 border-b border-hairline px-4 py-4 last:border-b-0 sm:px-5",
        tinted && "bg-page",
      )}
    >
      <div className="flex items-baseline gap-2">
        <h3 className="font-sans text-body-sm font-semibold text-primary">{title}</h3>
        {note && <p className="text-caption text-mocha">{note}</p>}
      </div>
      {children}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-body-sm text-mocha">{children}</p>;
}
