import { afterEach, describe, expect, it } from "vitest";

import { storedSessionId, storeSessionId } from "@/lib/active-session";

afterEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("the chat remembered for this tab", () => {
  it("remembers and forgets the chat on screen", () => {
    storeSessionId("s1");
    expect(storedSessionId()).toBe("s1");
    storeSessionId(null);
    expect(storedSessionId()).toBeNull();
  });

  // 운하, 2027-01-01: 튜토리얼 다시 보기 must land on a new chat.
  // 운하 2027-01-01: 튜토리얼 다시 보기는 새 채팅에서 열려야 한다.
  it("reopens nothing when the page is opened for a tutorial replay", () => {
    storeSessionId("s1");
    window.history.replaceState(null, "", "/chat?tutorial=1");
    expect(storedSessionId()).toBeNull();
    window.history.replaceState(null, "", "/chat?ask=테스트");
    expect(storedSessionId()).toBe("s1");
  });
});
