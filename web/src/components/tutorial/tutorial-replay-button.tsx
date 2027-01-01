"use client";

import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { storeSessionId } from "@/lib/active-session";
import { clearTutorialMark, TUTORIAL_REPLAY_PARAM } from "@/lib/tutorial";
import { cn } from "@/lib/utils";

/**
 * 이용 안내's replay link, like a game's "How to play" (운하 brief, 2026-12-23): clears
 * this device's mark and opens the tutorial on a fresh chat.
 *
 * 게임의 "How to play"처럼 이용 안내에서 튜토리얼을 다시 여는 링크 (운하 브리프,
 * 2026-12-23): 이 기기의 표시를 지우고 새 채팅에서 튜토리얼을 연다.
 */
export function TutorialReplayButton() {
  return (
    <Link
      href={`/chat?${TUTORIAL_REPLAY_PARAM}=1`}
      data-tutorial-replay=""
      onClick={() => {
        // Forget the chat this tab had open, so /chat lands on a new chat where the
        // tutorial can open (운하 2027-01-01).
        // 이 탭에 열려 있던 대화를 잊어, /chat이 튜토리얼이 열릴 수 있는 새 채팅으로 뜨게
        // 한다 (운하 2027-01-01).
        storeSessionId(null);
        try {
          clearTutorialMark(window.localStorage);
        } catch {
          // Storage blocked: the replay parameter still opens it.
          // 저장소가 막혀도 다시 보기 값으로 열린다.
        }
      }}
      className={cn(buttonVariants({ variant: "outline" }), "self-start")}
    >
      <RotateCcw aria-hidden className="size-4" />
      튜토리얼 다시 보기
    </Link>
  );
}
