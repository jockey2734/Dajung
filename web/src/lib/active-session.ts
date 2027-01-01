import { TUTORIAL_REPLAY_PARAM } from "@/lib/tutorial";

// The chat on screen, per browser tab, so a refresh reopens it (sessionStorage).
// 탭마다 화면에 떠 있는 대화. 새로고침하면 다시 연다 (sessionStorage).
const ACTIVE_SESSION_KEY = "dajung.activeSession";

// The chat to reopen in this tab, if any. A tutorial replay (/chat?tutorial=1) reopens
// nothing: the tutorial opens only on an empty chat, so reopening this tab's chat kept
// it from showing (운하 2027-01-01).
// 이 탭에서 다시 열 대화. 튜토리얼 다시 보기(/chat?tutorial=1)면 아무것도 다시 열지 않는다.
// 튜토리얼은 빈 채팅에서만 열려서, 이 탭의 대화를 다시 열면 뜨지 않았다 (운하 2027-01-01).
export function storedSessionId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    if (new URLSearchParams(window.location.search).get(TUTORIAL_REPLAY_PARAM) === "1") return null;
    return window.sessionStorage.getItem(ACTIVE_SESSION_KEY);
  } catch {
    return null;
  }
}

// Remember the chat on screen; null forgets it, so this tab next opens on a new chat.
// 화면에 뜬 대화를 기억한다. null이면 잊어서, 이 탭은 다음에 새 채팅으로 열린다.
export function storeSessionId(id: string | null): void {
  try {
    if (id) window.sessionStorage.setItem(ACTIVE_SESSION_KEY, id);
    else window.sessionStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Storage can be blocked (private mode); a refresh then opens a new chat.
    // 저장소가 막힐 수 있다(사생활 모드). 그러면 새로고침 시 새 채팅이 열린다.
  }
}
