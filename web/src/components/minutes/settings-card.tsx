"use client";

import { type FormEvent, type ReactNode, useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { KindToggle } from "@/components/minutes/kind-toggle";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  type Draft,
  MAX,
  autoTitle,
  dateProblem,
  groupByDepartment,
  isPresent,
  outsiders,
  semesterRange,
  withPresence,
} from "@/lib/minutes";
import { cn } from "@/lib/utils";
import type { MinutesKind, RosterMember } from "@/types/minutes";

// What the meeting was and who came (plan §5.4). Recording language and 글 다듬기 arrive with
// audio in a later step.
// 어떤 회의였고 누가 왔는지 (기획안 §5.4). 녹음 언어와 글 다듬기는 음성과 함께 뒤 단계에 온다.
export function SettingsCard({
  draft,
  semester,
  roster,
  rosterError,
  edit,
  className,
}: {
  draft: Draft;
  semester: string;
  roster: RosterMember[] | null;
  rosterError: string | null;
  edit: (change: (draft: Draft) => Draft) => void;
  className?: string;
}) {
  const range = semesterRange(semester);
  const problem = dateProblem(draft.meeting_date, semester);
  const dateHelp = useId();
  const titleHelp = useId();
  const titleMissing = draft.title.trim() === "";

  // An automatic title follows the date and the kind; one a person wrote stays.
  // 자동 제목은 날짜와 종류를 따라간다. 사람이 적은 제목은 그대로 둔다.
  function setMeeting(fields: { meeting_date?: string; kind?: MinutesKind }) {
    edit((d) => {
      const next = { ...d, ...fields };
      const auto = d.title === autoTitle(d.meeting_date, d.kind);
      return auto ? { ...next, title: autoTitle(next.meeting_date, next.kind) } : next;
    });
  }

  const members = roster ?? [];
  const others = outsiders(draft.attendees, members);
  const present = members.filter((member) => isPresent(draft.attendees, member)).length;
  const everyone = members.length > 0 && present === members.length;

  return (
    <section
      aria-label="회의 설정"
      className={cn("flex-col divide-y divide-hairline rounded-lg border border-card-border bg-canvas px-4 sm:px-5", className)}
    >
      <Row title="회의 정보">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            aria-label="회의 날짜"
            aria-invalid={problem !== null}
            aria-describedby={problem ? dateHelp : undefined}
            value={draft.meeting_date}
            min={range.min}
            max={range.max}
            className="w-40 tabular-nums pointer-coarse:h-11"
            onChange={(e) => setMeeting({ meeting_date: e.target.value })}
          />
          <KindToggle value={draft.kind} onChange={(kind) => setMeeting({ kind })} />
          <Input
            aria-label="회의 제목"
            aria-invalid={titleMissing}
            aria-describedby={titleMissing ? titleHelp : undefined}
            value={draft.title}
            maxLength={MAX.title}
            className="w-full sm:w-64 sm:flex-1 pointer-coarse:h-11"
            onChange={(e) => edit((d) => ({ ...d, title: e.target.value }))}
          />
        </div>
        {problem && (
          <p id={dateHelp} role="alert" className="text-caption text-semantic-error">
            {problem}
          </p>
        )}
        {titleMissing && (
          <p id={titleHelp} role="alert" className="text-caption text-semantic-error">
            제목을 적어 주세요. 비어 있으면 앞 제목이 남아요.
          </p>
        )}
      </Row>

      <Row title="안건">
        <Chips
          items={draft.agenda}
          itemName={(item) => item}
          onRemove={(index) => edit((d) => ({ ...d, agenda: d.agenda.filter((_, i) => i !== index) }))}
        >
          <AddField
            label="안건"
            maxLength={MAX.agendaChars}
            disabled={draft.agenda.length >= MAX.agenda}
            onAdd={(text) => edit((d) => ({ ...d, agenda: [...d.agenda, text] }))}
          />
        </Chips>
      </Row>

      <Row
        title="출석부"
        aside={
          members.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-body-sm-medium text-mocha tabular-nums">
                출석 {present}/{members.length}
                {others.length > 0 && ` + ${others.length}`}
              </span>
              <Button
                variant="outline"
                size="sm"
                aria-pressed={everyone}
                className="pointer-coarse:h-11"
                onClick={() => edit((d) => ({ ...d, attendees: withPresence(d.attendees, members, () => !everyone) }))}
              >
                {everyone ? "모두 해제" : "전원"}
              </Button>
            </div>
          )
        }
      >
        {rosterError && (
          <p role="alert" className="text-body-sm text-semantic-error">
            {rosterError}
          </p>
        )}
        {roster !== null && roster.length === 0 && (
          <p className="text-body-sm text-mocha">이 학기 명단이 아직 없어요. 참석자를 직접 적어 주세요.</p>
        )}
        {members.length > 0 && (
          <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-x-6 sm:gap-y-2">
            {groupByDepartment(members).map(([department, people]) => (
              <div key={department} role="group" aria-label={department} className="flex flex-wrap items-center gap-x-4">
                <span className="w-20 text-caption-bold text-mocha sm:w-auto">{department}</span>
                {people.map((member) => (
                  <label
                    key={`${member.name}-${member.position ?? ""}`}
                    className="flex min-h-8 cursor-pointer items-center gap-2 text-body-sm text-ink pointer-coarse:min-h-11"
                  >
                    <Checkbox
                      checked={isPresent(draft.attendees, member)}
                      onCheckedChange={(checked) =>
                        edit((d) => ({
                          ...d,
                          attendees: withPresence(d.attendees, members, (other) =>
                            other === member ? checked === true : isPresent(d.attendees, other),
                          ),
                        }))
                      }
                    />
                    {member.name}
                    {department === "회장단" && member.position && (
                      <span className="text-caption text-mocha">{member.position}</span>
                    )}
                  </label>
                ))}
              </div>
            ))}
          </div>
        )}
        {/* Without the roster we cannot tell who is an outsider, so show every name.
            명단을 모르면 누가 명단 밖인지 알 수 없어 이름을 다 보인다. */}
        <Chips
          items={others}
          itemName={(person) => person.name}
          onRemove={(index) =>
            edit((d) => ({ ...d, attendees: d.attendees.filter((person) => person !== outsiders(d.attendees, members)[index]) }))
          }
        >
          <AddField
            label="다른 참석자"
            maxLength={MAX.nameChars}
            disabled={draft.attendees.length >= MAX.attendees}
            onAdd={(name) =>
              edit((d) => ({ ...d, attendees: [...d.attendees, { name, department: null, position: null }] }))
            }
          />
        </Chips>
      </Row>
    </section>
  );
}

function Row({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 py-3.5 lg:grid-cols-[5rem_minmax(0,1fr)_auto]">
      <h3 className="self-start font-sans text-body-sm leading-8 font-semibold text-mocha">{title}</h3>
      <div
        className={cn(
          "col-span-2 row-start-2 flex min-w-0 flex-col justify-center gap-2 lg:col-start-2 lg:row-start-1",
          aside && "lg:col-span-1",
        )}
      >
        {children}
      </div>
      {aside && <div className="col-start-2 row-start-1 self-start lg:col-start-3">{aside}</div>}
    </div>
  );
}

function Chips<T>({
  items,
  itemName,
  onRemove,
  children,
}: {
  items: T[];
  itemName: (item: T) => string;
  onRemove: (index: number) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.map((item, index) => (
        <span
          key={`${index}-${itemName(item)}`}
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-hairline-strong bg-surface py-0.5 pr-1 pl-3 text-body-sm text-ink"
        >
          <span className="min-w-0 break-words">{itemName(item)}</span>
          <button
            type="button"
            aria-label={`${itemName(item)} 빼기`}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-mocha transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-primary pointer-coarse:size-9"
            onClick={() => onRemove(index)}
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </span>
      ))}
      {children}
    </div>
  );
}

// A dashed "+ 안건" pill that opens into a field; Enter adds and keeps it open for the next.
// 점선 "+ 안건" 알약. 누르면 입력칸이 되고, Enter로 더한 뒤 다음 것을 바로 적을 수 있다.
function AddField({
  label,
  maxLength,
  disabled,
  onAdd,
}: {
  label: string;
  maxLength: number;
  disabled: boolean;
  onAdd: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  function add() {
    const value = text.trim();
    if (value && !disabled) onAdd(value);
    setText("");
    return value !== "";
  }

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-hairline-strong px-3 text-body-sm text-mocha transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 pointer-coarse:h-11"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden className="size-3.5" />
        {label}
      </button>
    );
  }

  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!add()) setOpen(false);
      }}
    >
      <Input
        autoFocus
        aria-label={`${label} 적기`}
        value={text}
        maxLength={maxLength}
        disabled={disabled}
        className="w-48 rounded-full pointer-coarse:h-11"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          add();
          setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setText("");
            setOpen(false);
          }
        }}
      />
    </form>
  );
}
