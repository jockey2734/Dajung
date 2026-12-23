import { describe, expect, it } from "vitest";
import {
  TUTORIAL_KEY,
  boxPlacement,
  readTutorialMark,
  shouldStartTutorial,
  SPOTLIGHT_EDGE,
  spotlightBox,
  tutorialSteps,
} from "./tutorial";

const store = (value: string | null) => ({ getItem: (key: string) => (key === TUTORIAL_KEY ? value : null) });

describe("readTutorialMark", () => {
  it("reads done/skipped and treats anything else as not seen", () => {
    expect(readTutorialMark(store("done"))).toBe("done");
    expect(readTutorialMark(store("skipped"))).toBe("skipped");
    expect(readTutorialMark(store(null))).toBeNull();
    expect(readTutorialMark(store("junk"))).toBeNull();
  });

  // A browser that refuses storage must not get the tutorial on every visit.
  // 저장소를 막은 브라우저에서 방문마다 튜토리얼이 뜨면 안 된다.
  it("reports blocked storage as unavailable", () => {
    expect(readTutorialMark(null)).toBe("unavailable");
    expect(
      readTutorialMark({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe("unavailable");
  });
});

describe("shouldStartTutorial", () => {
  const base = { stored: null, emptyChat: true, consented: true, replay: false } as const;

  it("starts on an empty chat after consent on a device that has not seen it", () => {
    expect(shouldStartTutorial(base)).toBe(true);
  });

  it("waits for the consent sheet and for an empty chat", () => {
    expect(shouldStartTutorial({ ...base, consented: false })).toBe(false);
    expect(shouldStartTutorial({ ...base, emptyChat: false })).toBe(false);
    expect(shouldStartTutorial({ ...base, consented: false, replay: true })).toBe(false);
  });

  it("stays away once done, skipped or unrememberable, unless replayed", () => {
    for (const stored of ["done", "skipped", "unavailable"] as const) {
      expect(shouldStartTutorial({ ...base, stored })).toBe(false);
      expect(shouldStartTutorial({ ...base, stored, replay: true })).toBe(true);
    }
  });
});

describe("tutorialSteps", () => {
  // 운하 2026-12-23: every 집행부 role gets the 정보·활동 step; members do not.
  // 운하 2026-12-23: 집행부 모든 역할에 정보·활동 단계가 있고, 일반 부원에는 없다.
  it("gives members five steps and every 집행부 role six with 정보·활동", () => {
    expect(tutorialSteps("member").map((s) => s.id)).toEqual(["hello", "ask", "pages", "guide", "finish"]);
    for (const role of ["staff", "president", "owner", null] as const) {
      expect(tutorialSteps(role).map((s) => s.id)).toEqual([
        "hello",
        "ask",
        "pages",
        "staff-pages",
        "guide",
        "finish",
      ]);
    }
  });

  it("keeps member text away from 집행부-only pages", () => {
    const text = tutorialSteps("member").map((s) => s.text).join(" ");
    expect(text).not.toMatch(/자료와 정보|인수인계|정보와 활동은/);
  });

  it("never states numbers (the guide shows no limits)", () => {
    for (const role of ["member", "staff"] as const) {
      for (const step of tutorialSteps(role)) {
        expect(`${step.text} ${step.triedText ?? ""}`).not.toMatch(/\d/);
      }
    }
  });
});

describe("spotlightBox", () => {
  const viewport = { width: 1000, height: 800 };

  it("joins the visible boxes, padded, and ignores hidden (zero-size) ones", () => {
    expect(
      spotlightBox(
        [
          { top: 100, left: 200, width: 100, height: 40 },
          { top: 150, left: 250, width: 200, height: 40 },
          { top: 0, left: 0, width: 0, height: 0 },
        ],
        viewport,
      ),
    ).toEqual({ top: 92, left: 192, width: 266, height: 106 });
  });

  it("stays inside the screen with room for the ring, and returns null when nothing is visible", () => {
    // A tab bar touching the bottom edge: the ring keeps SPOTLIGHT_EDGE px on every side.
    // 화면 아래 끝에 닿은 탭 바: 테두리가 모든 쪽에서 SPOTLIGHT_EDGE px 안에 남는다.
    expect(spotlightBox([{ top: 760, left: 0, width: 1000, height: 40 }], viewport)).toEqual({
      top: 752,
      left: SPOTLIGHT_EDGE,
      width: 1000 - 2 * SPOTLIGHT_EDGE,
      height: 800 - SPOTLIGHT_EDGE - 752,
    });
    expect(spotlightBox([{ top: 0, left: 0, width: 0, height: 0 }], viewport)).toBeNull();
  });

  it("keeps clear of the iPhone status bar, Dynamic Island and home bar", () => {
    // A sideways iPhone: island on the left, home bar at the bottom.
    // 가로 아이폰: 왼쪽에 아일랜드, 아래에 홈 바.
    const safe = { top: 0, right: 62, bottom: 21, left: 62 };
    expect(spotlightBox([{ top: 300, left: 0, width: 1000, height: 500 }], viewport, 8, safe)).toEqual({
      top: 292,
      left: 62 + SPOTLIGHT_EDGE,
      width: 1000 - 2 * (62 + SPOTLIGHT_EDGE),
      height: 800 - 21 - SPOTLIGHT_EDGE - 292,
    });
  });
});

describe("boxPlacement", () => {
  it("puts the text box on the half away from the spotlight", () => {
    expect(boxPlacement(null, 800)).toBe("center");
    expect(boxPlacement({ top: 700, left: 0, width: 10, height: 60 }, 800)).toBe("top");
    expect(boxPlacement({ top: 20, left: 0, width: 10, height: 40 }, 800)).toBe("bottom");
  });
});
