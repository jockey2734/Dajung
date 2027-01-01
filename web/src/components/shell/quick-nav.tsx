"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  ClipboardList,
  Coffee,
  FileText,
  History,
  Landmark,
  MessageSquare,
  NotebookPen,
  ScrollText,
  Search,
  Shield,
  X,
} from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PAGES } from "@/components/shell/page-switcher";
import { semesterLabel } from "@/lib/activities";
import { QUICK_NAV_PER_GROUP, filterQuick, quickPages } from "@/lib/quick-nav";
import { cn } from "@/lib/utils";
import type { ActivityKind, SemestersOut } from "@/types/activities";
import type { Role } from "@/types/admin";

// Ctrl+K quick navigation (운하 brief, 2026-12-18): one dialog to jump to a page, my
// chat, a pantry item, or an activity record. Files are fetched once, the first time
// the dialog opens; a failed group says so and leaves the other groups alone.
// Ctrl+K 빠른 이동 (운하 브리프, 2026-12-18): 페이지, 내 대화, 찻장 항목, 활동 기록으로
// 바로 가는 대화창 하나. 자료는 대화창을 처음 열 때 한 번만 받고, 실패한 묶음은 그렇다고
// 알리며 다른 묶음은 그대로 둔다.

const LOAD_ERROR = "불러오지 못했습니다.";
const ACTIVE_SESSION_KEY = "dajung.activeSession";
// Other components listen for these window events (운하 2026-12-18).
// 다른 컴포넌트가 듣는 창 이벤트 (운하 2026-12-18).
const OPEN_SESSION_EVENT = "dajung:open-session";

type IconType = typeof Search;
type DataGroupKey = "sessions" | "pantry" | "activities";
type GroupKey = "pages" | DataGroupKey;

interface QuickItem {
  key: string;
  label: string;
  sublabel?: string;
  icon: IconType;
  run: () => void;
}

interface QuickGroup {
  key: GroupKey;
  label: string;
  items: QuickItem[];
  error?: string;
}

interface SessionRow {
  id: string;
  title: string;
}

interface PantryRow {
  id: string;
  name: string;
  pct: number;
}

interface ActivityRow {
  id: string;
  title: string;
  semester: string;
  kind: ActivityKind;
}

const PAGE_ICONS: Record<string, IconType> = {
  "/chat": MessageSquare,
  "/pantry": Coffee,
  "/files": FileText,
  "/minutes": ScrollText,
  "/info": ClipboardList,
  "/activities": NotebookPen,
  "/history": Landmark,
  "/guide": BookOpen,
  "/guide/updates": History,
  "/admin": Shield,
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

function itemId(index: number): string {
  return `quick-nav-item-${index}`;
}

export function QuickNav({ role, minutes = false }: { role: Role | null; minutes?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [activities, setActivities] = useState<ActivityRow[]>([]);
  const [failed, setFailed] = useState<Record<DataGroupKey, boolean>>({
    sessions: false,
    pantry: false,
    activities: false,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedRef = useRef(false);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) {
      setQuery("");
      setActiveIndex(0);
    }
  };

  // Ctrl+K on Windows/Linux, ⌘K on Mac. Capture the key so the browser's own
  // shortcut does not take it (checked in a browser, 2026-12-18).
  // 윈도·리눅스 Ctrl+K, 맥 ⌘K. 브라우저 기본 단축키가 가져가지 않게 키를 잡는다
  // (브라우저에서 확인, 2026-12-18).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!open) changeOpen(true);
        else setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Load each group once, on the first open. One failing group does not stop the rest.
  // 대화창을 처음 열 때 묶음마다 한 번 받는다. 한 묶음이 실패해도 나머지는 그대로.
  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    const markFailed = (key: DataGroupKey) => setFailed((prev) => ({ ...prev, [key]: true }));

    void getJson<{ sessions?: { id: string; title: string }[] }>("/api/sessions")
      .then((body) =>
        setSessions(
          (body.sessions ?? []).map((s) => ({ id: s.id, title: s.title || "제목 없는 대화" })),
        ),
      )
      .catch(() => markFailed("sessions"));

    void getJson<{ items?: { id: string; name: string; remaining_pct: number }[] }>("/api/pantry")
      .then((body) =>
        setPantry(
          (body.items ?? []).map((item) => ({
            id: item.id,
            name: item.name,
            pct: item.remaining_pct,
          })),
        ),
      )
      .catch(() => markFailed("pantry"));

    void (async () => {
      try {
        const semesters = await getJson<SemestersOut>("/api/activities/semesters");
        const lists = await Promise.all(
          (semesters.semesters ?? []).map((semester) =>
            getJson<{ activities?: ActivityRow[] }>(
              `/api/activities?semester=${encodeURIComponent(semester)}`,
            ),
          ),
        );
        setActivities(lists.flatMap((list) => list.activities ?? []));
      } catch {
        markFailed("activities");
      }
    })();
  }, [open]);

  const openSession = (id: string) => {
    try {
      window.sessionStorage.setItem(ACTIVE_SESSION_KEY, id);
    } catch {
      // Storage can be blocked; the event below still switches the open tab.
      // 저장소가 막힐 수 있다. 아래 이벤트는 열린 탭에서 여전히 대화를 바꾼다.
    }
    if (pathname.startsWith("/chat")) {
      window.dispatchEvent(new CustomEvent<string>(OPEN_SESSION_EVENT, { detail: id }));
    } else {
      router.push("/chat");
    }
  };

  const groups: QuickGroup[] = [
    {
      key: "pages",
      label: "페이지",
      items: quickPages(role, PAGES, minutes)
        .filter((page) => filterQuick([page], query, (p) => p.label).length > 0)
        .map((page) => ({
          key: `page:${page.href}`,
          label: page.label,
          icon: PAGE_ICONS[page.href] ?? FileText,
          run: () => router.push(page.href),
        })),
    },
    {
      key: "sessions",
      label: "내 대화",
      items: filterQuick(sessions, query, (s) => s.title, QUICK_NAV_PER_GROUP).map((s) => ({
        key: `session:${s.id}`,
        label: s.title,
        icon: MessageSquare,
        run: () => openSession(s.id),
      })),
      error: failed.sessions ? LOAD_ERROR : undefined,
    },
    {
      key: "pantry",
      label: "찻장 항목",
      items: filterQuick(pantry, query, (p) => p.name, QUICK_NAV_PER_GROUP).map((p) => ({
        key: `pantry:${p.id}`,
        label: p.name,
        sublabel: `${p.pct}%`,
        icon: Coffee,
        run: () => router.push(`/pantry#pantry-item-${encodeURIComponent(p.id)}`),
      })),
      error: failed.pantry ? LOAD_ERROR : undefined,
    },
    {
      key: "activities",
      label: "활동 기록",
      items: filterQuick(activities, query, (a) => a.title, QUICK_NAV_PER_GROUP).map((a) => ({
        key: `activity:${a.id}`,
        label: a.title,
        sublabel: `${semesterLabel(a.semester)} · ${a.kind}`,
        icon: NotebookPen,
        run: () =>
          router.push(
            `/activities?semester=${encodeURIComponent(a.semester)}#activity-${encodeURIComponent(a.id)}`,
          ),
      })),
      error: failed.activities ? LOAD_ERROR : undefined,
    },
  ];

  // A failed group still shows its heading and error when nothing was typed, or when
  // the query names the group. Empty groups with no error stay hidden.
  // 실패한 묶음은 검색어가 없거나 묶음 이름을 찾았을 때 제목과 오류를 보인다. 오류 없는
  // 빈 묶음은 숨긴다.
  const visibleGroups = groups.filter((group) => {
    if (group.items.length > 0 || group.error) return true;
    return false;
  });
  const shownGroups = visibleGroups.filter((group) => {
    if (!group.error || group.items.length > 0) return true;
    return filterQuick([group.label], query, (label) => label).length > 0;
  });

  const flat = shownGroups.flatMap((group) => group.items);
  const active = flat.length === 0 ? -1 : Math.min(activeIndex, flat.length - 1);
  const activeItem = active >= 0 ? flat[active] : undefined;

  const select = (item: QuickItem) => {
    setOpen(false);
    item.run();
  };

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (flat.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((active + 1) % flat.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((active - 1 + flat.length) % flat.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeItem) select(activeItem);
    }
  };

  let flatIndex = -1;

  return (
    <>
      {/* Phones only: the desktop top bar leaves Ctrl+K for the keyboard. */}
      {/* 휴대폰 전용: 넓은 화면은 Ctrl+K를 키보드에 맡긴다. */}
      <button
        type="button"
        aria-label="빠른 이동"
        title="빠른 이동"
        onClick={() => changeOpen(true)}
        className="inline-flex size-8 items-center justify-center rounded-lg text-taupe transition-colors hover:bg-muted hover:text-espresso sm:hidden"
      >
        <Search className="size-4" aria-hidden="true" />
      </button>

      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className="gap-0 overflow-hidden p-0 sm:max-w-lg"
        >
          <DialogTitle className="sr-only">빠른 이동</DialogTitle>
          <DialogDescription className="sr-only">
            페이지, 내 대화, 찻장 항목, 활동 기록을 찾아 이동합니다.
          </DialogDescription>

          <div className="flex items-center gap-2 border-b border-hairline px-4">
            <Search className="size-4 shrink-0 text-taupe" aria-hidden="true" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onInputKeyDown}
              role="combobox"
              aria-expanded="true"
              aria-controls="quick-nav-list"
              aria-autocomplete="list"
              aria-activedescendant={active >= 0 ? itemId(active) : undefined}
              aria-label="빠른 이동 검색"
              placeholder="페이지, 대화, 찻장, 활동 찾기"
              autoComplete="off"
              spellCheck={false}
              className="h-12 min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-taupe"
            />
            <button
              type="button"
              aria-label="닫기"
              title="닫기"
              onClick={() => changeOpen(false)}
              className="-mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-taupe transition-colors hover:bg-muted hover:text-espresso"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-[60dvh] overflow-y-auto p-2">
            {flat.length === 0 && shownGroups.length === 0 ? (
              <p className="px-3 py-8 text-center text-body-sm text-taupe">찾는 것이 없습니다.</p>
            ) : (
              <div id="quick-nav-list" role="listbox" aria-label="빠른 이동 결과" className="flex flex-col gap-1">
                {shownGroups.map((group) => (
                  <div key={group.key} role="group" aria-label={group.label} className="flex flex-col gap-0.5">
                    <div className="px-3 pt-2 pb-1 text-caption-bold text-taupe">{group.label}</div>
                    {group.items.map((item) => {
                      flatIndex += 1;
                      const index = flatIndex;
                      const isActive = index === active;
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.key}
                          id={itemId(index)}
                          role="option"
                          aria-selected={isActive}
                          onMouseMove={() => setActiveIndex(index)}
                          onClick={() => select(item)}
                          className={cn(
                            "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-body text-ink",
                            isActive ? "bg-primary-soft text-primary" : "hover:bg-muted",
                          )}
                        >
                          <Icon className="size-4 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {item.sublabel && (
                            <span className="shrink-0 text-caption text-taupe">{item.sublabel}</span>
                          )}
                        </div>
                      );
                    })}
                    {group.error && group.items.length === 0 && (
                      <p className="px-3 py-2 text-body-sm text-semantic-error">{group.error}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
