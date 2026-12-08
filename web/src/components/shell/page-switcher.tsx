"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Coffee, FileText, MessageSquare } from "lucide-react";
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
    <div className="flex items-center gap-1 rounded-full bg-surface p-1">
      {PAGES.map(({ href, label, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-body-sm-medium text-taupe transition-colors",
              active && "bg-canvas text-ink shadow-[0_1px_2px_0_rgba(15,15,15,0.06)]",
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
