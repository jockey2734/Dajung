import { isExecutive } from "@/lib/roles";
import type { Role } from "@/types/admin";

// First-use tutorial (운하 brief, 2026-12-23): a short game-style walk through the chat
// screen that ends at 이용 안내. Remembered per device (운하 2A), shown once to everyone
// including existing members (1A).
// 첫 사용 튜토리얼 (운하 브리프, 2026-12-23): 채팅 화면을 게임처럼 짧게 둘러보고 이용
// 안내로 잇는다. 기기별로 기억하고(운하 2A), 기존 부원을 포함해 모두에게 한 번 보인다(1A).

export const TUTORIAL_KEY = "dajung_tutorial";
// /chat?tutorial=1 replays it (the 이용 안내 button).
// /chat?tutorial=1이면 다시 본다 (이용 안내 버튼).
export const TUTORIAL_REPLAY_PARAM = "tutorial";
export const TUTORIAL_SKIP_TOAST = "튜토리얼은 이용 안내에서 언제든 다시 볼 수 있어요.";

export type TutorialMark = "done" | "skipped";
export type TutorialStored = TutorialMark | null | "unavailable";

/**
 * Read the device's mark. A browser that refuses storage counts as "unavailable", so the
 * tutorial stays away rather than opening on every visit.
 *
 * 이 기기의 표시를 읽는다. 저장소를 막은 브라우저는 "unavailable"로, 방문마다 뜨지 않게
 * 아예 띄우지 않는다.
 */
export function readTutorialMark(storage: Pick<Storage, "getItem"> | null): TutorialStored {
  if (!storage) return "unavailable";
  try {
    const value = storage.getItem(TUTORIAL_KEY);
    return value === "done" || value === "skipped" ? value : null;
  } catch {
    return "unavailable";
  }
}

export function writeTutorialMark(storage: Pick<Storage, "setItem"> | null, mark: TutorialMark): void {
  try {
    storage?.setItem(TUTORIAL_KEY, mark);
  } catch {
    // Nothing to do: the tutorial simply may show again on this device.
    // 할 일 없음: 이 기기에서 다시 뜰 수 있을 뿐이다.
  }
}

export function clearTutorialMark(storage: Pick<Storage, "removeItem"> | null): void {
  try {
    storage?.removeItem(TUTORIAL_KEY);
  } catch {
    // Same as above.
    // 위와 같다.
  }
}

/**
 * Whether to open the tutorial now: an empty chat, consent done, and either a replay
 * request or a device that has not seen it (and can remember that it has).
 *
 * 지금 튜토리얼을 열지: 빈 채팅이고 동의를 마쳤으며, 다시 보기 요청이거나 아직 보지 않은
 * (그리고 봤다고 기억할 수 있는) 기기일 때.
 */
export function shouldStartTutorial({
  stored,
  emptyChat,
  consented,
  replay,
}: {
  stored: TutorialStored;
  emptyChat: boolean;
  consented: boolean;
  replay: boolean;
}): boolean {
  if (!emptyChat || !consented) return false;
  if (replay) return true;
  return stored === null;
}

export interface TutorialStep {
  id: "hello" | "ask" | "pages" | "staff-pages" | "guide" | "finish";
  // data-tutorial names to spotlight; every visible match is joined into one hole.
  // 비출 data-tutorial 이름. 보이는 것을 모두 합쳐 구멍 하나로 만든다.
  target: string | null;
  text: string;
  // Step "ask" only: the line after an example question was tapped.
  // "ask" 단계만: 예시 질문을 누른 뒤의 문장.
  triedText?: string;
}

const HELLO_STAFF =
  "안녕하세요! 다정 동아리의 도우미, 다정 AI예요. 차 지식부터 운영 규칙·인수인계까지 동아리 자료를 찾아 근거와 함께 답해 드려요.";
const HELLO_MEMBER =
  "안녕하세요! 다정 동아리의 도우미, 다정 AI예요. 차·커피·도구가 궁금하면 동아리 정리 자료를 찾아 답해 드려요.";
const PAGES_MEMBER = "찻장에서는 동아리의 차를, 활동과 연혁에서는 다정이 해 온 일을 볼 수 있어요.";
const PAGES_STAFF = `${PAGES_MEMBER} 자료와 정보에서는 동아리 문서와 정리 노트를 다뤄요.`;
// 운하 2026-12-23: remind every 집행부 role to keep 정보 and 활동 current. Both accept
// edits from any staff role (StaffUser); only 정보 is re-indexed for answers.
// 운하 2026-12-23: 집행부 모두에게 정보·활동을 늘 고쳐 두라고 알린다. 둘 다 집행부 누구나
// 고칠 수 있고(StaffUser), 답에 쓰이도록 다시 색인되는 것은 정보뿐이다.
const STAFF_PAGES =
  "정보와 활동은 집행부 모두가 함께 채우는 페이지예요. 동아리 정보가 바뀌면 정보를, 모임이나 행사를 하면 활동을 바로 고쳐 주세요. 정보에 적은 내용은 다정 AI가 답할 때도 써요.";

/**
 * The steps for a role: five for members, six for 집행부 (who also get 정보·활동). A null
 * role (/auth/me failed) sees the 집행부 menu, so it gets the 집행부 steps.
 *
 * 역할별 단계: 일반 부원 다섯, 집행부 여섯(정보·활동 단계가 더 있다). 역할이 null(/auth/me
 * 실패)이면 집행부 메뉴가 보이므로 집행부 단계를 쓴다.
 */
export function tutorialSteps(role: Role | null): TutorialStep[] {
  const staff = role === null || isExecutive(role);
  return [
    { id: "hello", target: null, text: staff ? HELLO_STAFF : HELLO_MEMBER },
    {
      id: "ask",
      target: "ask",
      text: "궁금한 건 여기에 쓰면 돼요. 아래 예시 질문을 하나 눌러 볼까요?",
      triedText: "좋아요! 보내기를 누르면 답이 와요. 지금은 보내지 않아도 돼요.",
    },
    { id: "pages", target: "pages", text: staff ? PAGES_STAFF : PAGES_MEMBER },
    ...(staff ? [{ id: "staff-pages" as const, target: "staff-pages", text: STAFF_PAGES }] : []),
    { id: "guide", target: "guide", text: "헷갈리면 언제든 이 책을 눌러 이용 안내를 보세요." },
    { id: "finish", target: null, text: "이제 준비 끝이에요! 이용 안내에서 더 자세히 볼까요?" },
  ];
}

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

// Room kept between the spotlight and the screen edge so its 2px ring stays visible
// (the bottom tab bar touches the bottom edge, and the ring used to fall off it).
// 스포트라이트와 화면 끝 사이에 남기는 틈. 2px 테두리가 보이게 한다(아래 탭 바는 화면
// 아래 끝에 닿아, 테두리가 화면 밖으로 빠졌었다).
export const SPOTLIGHT_EDGE = 3;

/** Safe-area insets in px (iPhone status bar, Dynamic Island, home bar); 0 elsewhere.
 *  안전 영역 여백 px (아이폰 상태 표시줄·다이내믹 아일랜드·홈 바). 다른 기기는 0. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Join the visible boxes (zero-size ones are hidden elements, e.g. the phone tab bar on
 * a wide screen) into one, padded and kept inside the safe part of the viewport with
 * room for the ring. Null when none is visible.
 *
 * 보이는 상자들(크기 0은 숨은 요소, 예: 넓은 화면의 휴대폰 탭 바)을 하나로 합치고 여백을
 * 더해, 테두리가 보이도록 화면의 안전 영역 안에 둔다. 보이는 것이 없으면 null.
 */
export function spotlightBox(
  boxes: Box[],
  viewport: { width: number; height: number },
  pad = 8,
  safe: Insets = NO_INSETS,
): Box | null {
  const visible = boxes.filter((b) => b.width > 0 && b.height > 0);
  if (visible.length === 0) return null;
  const edge = SPOTLIGHT_EDGE;
  const top = Math.max(safe.top + edge, Math.min(...visible.map((b) => b.top)) - pad);
  const left = Math.max(safe.left + edge, Math.min(...visible.map((b) => b.left)) - pad);
  const bottom = Math.min(
    viewport.height - safe.bottom - edge,
    Math.max(...visible.map((b) => b.top + b.height)) + pad,
  );
  const right = Math.min(
    viewport.width - safe.right - edge,
    Math.max(...visible.map((b) => b.left + b.width)) + pad,
  );
  return { top, left, width: right - left, height: bottom - top };
}

/**
 * Where the text box goes: the half of the screen away from the spotlight, or the middle
 * when nothing is lit.
 *
 * 대화 상자의 자리: 비추는 곳의 반대쪽 절반, 비추는 곳이 없으면 가운데.
 */
export function boxPlacement(hole: Box | null, viewportHeight: number): "top" | "bottom" | "center" {
  if (!hole) return "center";
  return hole.top + hole.height / 2 > viewportHeight / 2 ? "top" : "bottom";
}
