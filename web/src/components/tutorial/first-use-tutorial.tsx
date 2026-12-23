"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { MascotMedallion } from "@/components/scene/mascot-medallion";
import { flashToast } from "@/components/shell/toast-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { useConsented, useRole } from "@/lib/role-context";
import {
  TUTORIAL_REPLAY_PARAM,
  TUTORIAL_SKIP_TOAST,
  boxPlacement,
  readTutorialMark,
  shouldStartTutorial,
  spotlightBox,
  tutorialSteps,
  writeTutorialMark,
  type Box,
  type Insets,
  type TutorialMark,
} from "@/lib/tutorial";
import { cn } from "@/lib/utils";

// The page settles first, so the spotlight lands on where things really are.
// 페이지가 자리 잡은 뒤에 시작해야 비추는 곳이 실제 자리에 맞는다.
const START_DELAY_MS = 600;
// One letter at a time, like a game's text box; a tap shows the rest at once.
// 게임 대화 상자처럼 한 글자씩. 누르면 나머지가 한 번에 나온다.
const TYPE_MS = 25;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function targets(name: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(`[data-tutorial~="${name}"]`));
}

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

// The screen's safe-area insets, read off a hidden probe (CSS env() has no JS API).
// 화면의 안전 영역 여백. 숨은 측정용 요소로 읽는다(CSS env()는 JS로 읽을 수 없다).
function safeInsets(): Insets {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const insets = {
    top: px(style.paddingTop),
    right: px(style.paddingRight),
    bottom: px(style.paddingBottom),
    left: px(style.paddingLeft),
  };
  probe.remove();
  return insets;
}

function boxOf(el: HTMLElement): Box {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

// A full-screen layer with a rectangular hole: clicks pass through the hole only.
// 사각 구멍이 난 전체 화면 막: 클릭은 구멍으로만 지나간다.
function holeClip(hole: Box): string {
  const l = `${hole.left}px`;
  const t = `${hole.top}px`;
  const r = `${hole.left + hole.width}px`;
  const b = `${hole.top + hole.height}px`;
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l} ${t}, ${r} ${t}, ${r} ${b}, ${l} ${b}, ${l} ${t})`;
}

/**
 * The first-use tutorial (운하 brief, 2026-12-23): the mascot walks a new user through
 * the chat screen in a game-style text box, spotlighting the real controls, and ends at
 * 이용 안내. A big 건너뛰기 (and Esc) ends it at any step. It opens only on an empty chat
 * after the privacy consent, once per device; 이용 안내 can replay it.
 *
 * 첫 사용 튜토리얼 (운하 브리프, 2026-12-23): 마스코트가 게임 대화 상자로 채팅 화면을
 * 안내하며 실제 버튼을 비추고, 이용 안내로 마친다. 큰 건너뛰기(와 Esc)로 어느 단계에서든
 * 끝낼 수 있다. 개인정보 동의 뒤 빈 채팅에서만, 기기마다 한 번 열리고, 이용 안내에서 다시
 * 볼 수 있다.
 */
export function FirstUseTutorial({ emptyChat }: { emptyChat: boolean }) {
  const role = useRole();
  const consented = useConsented();
  const reduce = useReducedMotion();
  const steps = useMemo(() => tutorialSteps(role), [role]);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [tried, setTried] = useState(false);
  const [hole, setHole] = useState<Box | null>(null);
  const [clickHole, setClickHole] = useState<Box | null>(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [shown, setShown] = useState(0);
  const replay = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  const titleId = useId();
  const textId = useId();

  const step = steps[Math.min(index, steps.length - 1)];
  const text = step.id === "ask" && tried && step.triedText ? step.triedText : step.text;
  const typed = shown >= text.length;
  const last = index === steps.length - 1;

  // /chat?tutorial=1 (이용 안내's replay button): note it once and drop it from the URL.
  // /chat?tutorial=1 (이용 안내의 다시 보기 버튼): 한 번 적어 두고 주소에서 뺀다.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get(TUTORIAL_REPLAY_PARAM) !== "1") return;
    replay.current = true;
    params.delete(TUTORIAL_REPLAY_PARAM);
    const rest = params.toString();
    window.history.replaceState(null, "", rest ? `/chat?${rest}` : "/chat");
  }, []);

  useEffect(() => {
    if (open) return;
    const start = shouldStartTutorial({
      stored: readTutorialMark(storage()),
      emptyChat,
      consented,
      replay: replay.current,
    });
    if (!start) return;
    const timer = window.setTimeout(() => {
      replay.current = false;
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setIndex(0);
      setTried(false);
      setOpen(true);
    }, START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [open, emptyChat, consented]);

  // Measure the spotlight (and, on the 'ask' step, the clickable example list).
  // 비추는 곳(그리고 'ask' 단계에서는 누를 수 있는 예시 목록)을 잰다.
  useEffect(() => {
    if (!open) return;
    const name = step.target;
    if (name) targets(name).find(visible)?.scrollIntoView?.({ block: "nearest" });
    const measure = () => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const safe = safeInsets();
      setViewportHeight(viewport.height);
      setHole(name ? spotlightBox(targets(name).map(boxOf), viewport, 8, safe) : null);
      setClickHole(
        step.id === "ask" ? spotlightBox(targets("examples").map(boxOf), viewport, 0, safe) : null,
      );
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, step.id, step.target]);

  // Type the line out; reduced motion shows it whole.
  // 문장을 한 글자씩. 동작 줄이기면 처음부터 다 보인다.
  useEffect(() => {
    if (!open) return;
    if (reduce) {
      setShown(text.length);
      return;
    }
    setShown(0);
    const timer = window.setInterval(() => {
      setShown((n) => {
        if (n >= text.length) window.clearInterval(timer);
        return Math.min(n + 1, text.length);
      });
    }, TYPE_MS);
    return () => window.clearInterval(timer);
  }, [open, text, reduce]);

  // Keep focus on the step's main button: on open, on each step, and after an example
  // question (which focuses the composer) was tapped.
  // 단계의 주 버튼에 초점을 둔다: 열 때, 단계마다, 예시 질문(입력창에 초점을 준다)을
  // 누른 뒤에.
  useEffect(() => {
    if (open) primaryRef.current?.focus();
  }, [open, index, tried]);

  // The 'try it' step: tapping an example fills the box (the page does that) and counts.
  // '해 보기' 단계: 예시를 누르면 입력창이 채워지고(페이지가 한다) 해 본 것으로 친다.
  useEffect(() => {
    if (!open || step.id !== "ask") return;
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-tutorial~="examples"] button')) {
        setTried(true);
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open, step.id]);

  const close = useCallback(
    (mark: TutorialMark) => {
      writeTutorialMark(storage(), mark);
      setOpen(false);
      const back = returnFocus.current;
      const fallback = document.querySelector<HTMLElement>('[data-tutorial~="ask"] textarea');
      (back && back !== document.body && back.isConnected ? back : fallback)?.focus();
    },
    [],
  );

  const skip = useCallback(() => {
    close("skipped");
    flashToast(TUTORIAL_SKIP_TOAST);
  }, [close]);

  const next = useCallback(() => {
    if (!typed) {
      setShown(text.length);
      return;
    }
    if (!last) setIndex((i) => i + 1);
  }, [typed, text.length, last]);

  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // 이용 안내 is a real link; this only marks the tutorial done and closes it.
  // 이용 안내는 진짜 링크다. 여기서는 끝났다고 적고 닫기만 한다.
  const finish = useCallback(() => close("done"), [close]);

  // Esc skips, ←/→ step, and Tab stays among the tutorial's buttons (plus the example
  // questions on the 'try it' step).
  // Esc는 건너뛰기, ←/→는 단계 이동, Tab은 튜토리얼 버튼(해 보기 단계는 예시 질문 포함)
  // 안에서만 돈다.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        skip();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (!last) next();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        back();
      } else if (event.key === "Tab") {
        const list = [
          skipRef.current,
          ...(step.id === "ask" ? targets("examples").flatMap((el) => Array.from(el.querySelectorAll("button"))) : []),
          ...Array.from(dialogRef.current?.querySelectorAll<HTMLElement>("button, a[href]") ?? []),
        ].filter((el): el is HTMLElement => el !== null);
        if (list.length === 0) return;
        const at = list.indexOf(document.activeElement as HTMLElement);
        const to = event.shiftKey
          ? at <= 0
            ? list.length - 1
            : at - 1
          : at === -1 || at === list.length - 1
            ? 0
            : at + 1;
        event.preventDefault();
        list[to].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, step.id, last, next, back, skip]);

  if (!open) return null;

  const place = boxPlacement(hole, viewportHeight || 1);

  return (
    <div data-tutorial-root="" className="pointer-events-none fixed inset-0 z-[60]">
      {/* Clicks never reach the page, except through the example list on 'try it'.
          클릭은 페이지에 닿지 않는다. '해 보기' 단계의 예시 목록만 지나간다. */}
      <div
        aria-hidden
        data-tutorial-blocker=""
        className="pointer-events-auto absolute inset-0"
        style={clickHole ? { clipPath: holeClip(clickHole) } : undefined}
      />
      {hole ? (
        <div
          aria-hidden
          data-tutorial-hole=""
          className="pointer-events-none absolute rounded-xl shadow-[0_0_0_200vmax_var(--color-tutorial-scrim)] ring-2 ring-medallion-rim/80 motion-safe:transition-[top,left,width,height] motion-safe:duration-200"
          style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-tutorial-scrim" />
      )}

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        data-tutorial-box={place}
        onClick={() => {
          if (!typed) setShown(text.length);
        }}
        className={cn(
          "pointer-events-auto absolute inset-x-3 mx-auto flex max-w-xl flex-col gap-3 rounded-2xl border border-medallion-rim/60 bg-auth-card p-4 shadow-[0_12px_40px_rgba(36,24,16,0.25)] sm:p-5",
          "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200",
          // Above the tab bar on phones; clear of the iPhone home bar when sideways.
          // 휴대폰은 탭 바 위, 가로 아이폰은 홈 바 위.
          place === "bottom" &&
            "bottom-[max(calc(var(--tabbar-h,0px)+1rem),calc(env(safe-area-inset-bottom)+0.5rem))]",
          place === "center" && "top-1/2 -translate-y-1/2",
          // Short screens (landscape phones): a tighter box so it fits beside the spotlight.
          // 낮은 화면(가로 휴대폰): 비추는 곳 옆에 들어가게 상자를 줄인다.
          "[@media(max-height:480px)]:gap-2 [@media(max-height:480px)]:p-3",
        )}
        // Above the spotlight, anchored to it, so a tall spotlight on a short screen never
        // ends up under the box.
        // 비추는 곳 바로 위에 붙여, 낮은 화면의 큰 스포트라이트가 상자 밑에 깔리지 않게 한다.
        style={place === "top" && hole ? { bottom: viewportHeight - hole.top + 12 } : undefined}
      >
        <div className="flex items-center gap-3">
          <MascotMedallion className="size-12 shrink-0 [@media(max-height:480px)]:size-8" />
          <h2 id={titleId} className="flex-1 font-heading text-heading-4 font-bold text-ink">
            다정 AI<span className="sr-only"> 튜토리얼</span>
          </h2>
          <p className="text-caption text-taupe tabular-nums">
            {index + 1} / {steps.length}
          </p>
        </div>
        {/* What screen readers get: the whole line at once, with the step number.
            화면 읽기 프로그램에는 단계 번호와 함께 문장 전체를 한 번에 준다. */}
        <p id={textId} aria-live="polite" className="sr-only">
          {index + 1} / {steps.length}단계. {text}
        </p>
        <p aria-hidden data-tutorial-text="" className="min-h-[3lh] text-body text-ink [@media(max-height:480px)]:min-h-[2lh] [@media(max-height:480px)]:text-body-sm">
          {text.slice(0, shown)}
          <span className="invisible">{text.slice(shown)}</span>
        </p>
        <div className="flex items-center justify-end gap-2">
          {last ? (
            <>
              <Button variant="ghost" onClick={finish}>
                바로 채팅하기
              </Button>
              <Link ref={primaryRef} href="/guide" onClick={finish} className={buttonVariants()}>
                이용 안내 보러 가기
              </Link>
            </>
          ) : (
            <>
              {index > 0 && (
                <Button variant="ghost" onClick={back}>
                  이전
                </Button>
              )}
              <Button ref={primaryRef} onClick={next}>
                다음
              </Button>
            </>
          )}
        </div>
      </div>

      {/* The big skip: right edge, just under the top bar (and the phone's chat row), so it
          never covers the book icon or the tab bar the steps light up.
          큰 건너뛰기: 오른쪽 끝, 위 막대(휴대폰은 채팅 줄) 바로 아래. 단계가 비추는 책
          아이콘과 탭 바를 가리지 않는다. */}
      <button
        ref={skipRef}
        type="button"
        onClick={skip}
        data-tutorial-skip=""
        className="pointer-events-auto absolute top-[calc(var(--topbar-h,3.5rem)+3.25rem)] right-[max(0.75rem,env(safe-area-inset-right))] inline-flex h-12 items-center gap-2 rounded-full border border-hairline-strong bg-auth-card/95 px-5 text-body-medium text-ink shadow-[0_4px_16px_rgba(36,24,16,0.18)] backdrop-blur-sm transition-colors hover:bg-auth-card focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:top-[calc(var(--topbar-h,3.5rem)+0.75rem)]"
      >
        건너뛰기
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}
