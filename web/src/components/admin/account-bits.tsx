"use client";

import { Ban, CalendarClock, CupSoda, KeyRound, MoreHorizontal, Pencil, PlayCircle, UserCheck, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABELS } from "@/lib/roles";
import { cn } from "@/lib/utils";
import type { AdminUserOut, Role } from "@/types/admin";

// Same-height role pills in warm tones (2026-12-13).
// 같은 높이의 따뜻한 역할 알약 (2026-12-13).
// The owner pill stays an espresso chip with gold ink after dark, not an ivory slab (운하 brief, 2026-12-16).
// 관리자 알약은 어둠 속에서도 상아색 덩어리가 아니라 금빛 글자의 에스프레소 칩 (운하 브리프, 2026-12-16).
export function RoleBadge({ role }: { role: Role }) {
  const style =
    role === "owner"
      ? "bg-role-owner text-role-owner-ink border-role-owner"
      : role === "president"
        ? "bg-primary text-on-primary border-primary"
        : role === "staff"
          ? "bg-surface text-mocha border-hairline"
          : "bg-canvas text-taupe border-dashed border-hairline-strong";
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full border px-2 text-caption-bold whitespace-nowrap",
        style,
      )}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export function PantryBadge() {
  return (
    <span className="inline-flex h-5 items-center rounded-full border border-primary-soft bg-primary-soft px-2 text-caption whitespace-nowrap text-primary">
      찻장 편집
    </span>
  );
}

// A small dot and dark text (2026-12-13): green 활성, red 중지.
// 작은 점과 진한 글씨 (2026-12-13): 초록 활성, 빨강 중지.
export function StatusDot({ status }: { status: AdminUserOut["status"] }) {
  const active = status === "active";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-ink">
      <span
        aria-hidden
        className={cn("size-1.5 rounded-full", active ? "bg-tea-green" : "bg-semantic-error")}
      />
      {active ? "활성" : "중지"}
    </span>
  );
}

// Only staff have an end date (ADR-034, 2026-12-10). Clicking it opens 임기 수정;
// a pencil shows on hover (2026-12-13). A passed date stays red until the account
// turns into a member at its next request.
// 만료일은 집행부만 있다 (ADR-034, 2026-12-10). 날짜를 누르면 임기 수정이 열리고,
// 마우스를 올리면 연필이 보인다 (2026-12-13). 지난 날짜는 다음 요청 때 일반 부원이
// 될 때까지 빨갛게 보인다.
export function StaffTerm({ expiresAt, onEdit }: { expiresAt: string | null; onEdit: () => void }) {
  const day = expiresAt ? expiresAt.slice(0, 10) : "없음";
  const passed = expiresAt !== null && new Date(expiresAt).getTime() < Date.now();
  return (
    <button
      type="button"
      aria-label={`${day} 임기 수정`}
      onClick={onEdit}
      className={cn(
        "group/term inline-flex items-center gap-1 rounded tabular-nums hover:text-ink focus-visible:outline-2 focus-visible:outline-ring",
        passed && "text-semantic-error",
      )}
    >
      {day}
      <Pencil
        aria-hidden
        className="size-3 opacity-0 transition-opacity group-hover/term:opacity-60 group-focus-visible/term:opacity-60"
      />
    </button>
  );
}

export interface AccountMenuActions {
  // Phones only: 정보 수정 moves into the menu (운하 2026-12-13).
  // 휴대폰만: 정보 수정이 메뉴 안으로 들어간다 (운하 2026-12-13).
  edit?: () => void;
  term?: () => void;
  promote?: () => void;
  pantry?: { on: boolean; busy: boolean; toggle: () => void };
  demote?: () => void;
  reset: () => void;
  suspend: () => void;
  // Owner rows for a president viewer: nothing here can run.
  // 회장이 보는 운영자 행: 여기 어떤 것도 실행할 수 없다.
  locked: boolean;
  // Nobody suspends themselves (the API says 422 too).
  // 자기 자신은 중지할 수 없다 (API도 422).
  self: boolean;
  active: boolean;
}

// Everything but 정보 수정 behind ⋯, the red 계정 중지 last (운하 2026-12-13).
// The menu opens in a portal, so the table never clips it.
// 정보 수정 말고는 모두 ⋯ 안에, 빨간 계정 중지는 맨 아래 (운하 2026-12-13).
// 메뉴는 포털로 열려 표에 잘리지 않는다.
export function AccountMenu({ name, actions }: { name: string; actions: AccountMenuActions }) {
  const { edit, term, promote, pantry, demote, reset, suspend, locked, self, active } = actions;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${name} 메뉴`}
          className="h-8 w-8 text-taupe hover:text-ink"
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {edit && (
          <DropdownMenuItem disabled={locked} onClick={edit}>
            <Pencil className="mr-2 size-4" /> 정보 수정
          </DropdownMenuItem>
        )}
        {term && (
          <DropdownMenuItem onClick={term}>
            <CalendarClock className="mr-2 size-4" /> 임기 수정
          </DropdownMenuItem>
        )}
        {promote && (
          <DropdownMenuItem onClick={promote}>
            <UserCheck className="mr-2 size-4" /> 집행부로 지정
          </DropdownMenuItem>
        )}
        {pantry && (
          <DropdownMenuItem disabled={pantry.busy} onClick={pantry.toggle}>
            <CupSoda className="mr-2 size-4" /> {pantry.on ? "찻장 편집 끄기" : "찻장 편집 허락"}
          </DropdownMenuItem>
        )}
        {demote && (
          <DropdownMenuItem onClick={demote}>
            <UserMinus className="mr-2 size-4" /> 일반 부원으로
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={locked} onClick={reset}>
          <KeyRound className="mr-2 size-4" /> 비밀번호 재설정
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {active ? (
          <DropdownMenuItem
            disabled={locked || self}
            onClick={suspend}
            className="text-semantic-error focus:bg-semantic-error-soft focus:text-semantic-error"
          >
            <Ban className="mr-2 size-4" /> 계정 중지
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled={locked || self} onClick={suspend}>
            <PlayCircle className="mr-2 size-4" /> 계정 재개
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
