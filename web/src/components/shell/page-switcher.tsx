"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Coffee, FileText, MessageSquare } from "lucide-react";
import { pageThemeFor } from "@/components/shell/page-theme";
import { isExecutive } from "@/lib/roles";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/admin";

const PAGES = [
  { href: "/chat", label: "채팅", icon: MessageSquare },
  { href: "/pantry", label: "찻장", icon: Coffee },
  { href: "/files", label: "자료", icon: FileText },
  { href: "/info", label: "정보", icon: ClipboardList },
] as const;

export function PageSwitcher({ role }: { role: Role | null }) {
  const pathname = usePathname();
  // Normal members only have chat, so there is nothing to switch to (ADR-034).
  // null (me failed) keeps every page — the API still guards them.
  // 일반 부원은 채팅뿐이라 바꿀 페이지가 없다 (ADR-034).
  // null(me 실패)은 다 보여 준다 — API가 여전히 막는다.
  if (role !== null && !isExecutive(role)) return null;

  return (
    <div className="flex items-center gap-0.5 rounded-[11px] border border-hairline-strong bg-canvas p-0.5">
      {PAGES.map(({ href, label, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            // Each pill carries its own page's theme, so hovering 찻장 previews
            // green even while chat is open (globals.css [data-page]).
            // 버튼마다 제 페이지 테마를 달아, 채팅 중에도 찻장에 올리면 초록이 미리 보인다.
            data-page={pageThemeFor(href) ?? "chat"}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-body-sm-medium transition-colors",
              // The selected page wears its own colour (page-theme.tsx sets the
              // primary family per page; chat stays espresso).
              // 선택된 페이지는 제 색을 입는다 (page-theme.tsx가 페이지마다 primary를
              // 정한다 — 채팅은 에스프레소).
              active
                ? "bg-primary font-semibold text-primary-foreground"
                : "text-mocha hover:bg-primary-soft hover:text-primary",
            )}
          >
            <Icon className="size-4" />
            {label}
          </Link>
        );
      })}
    </div>
  );
}
