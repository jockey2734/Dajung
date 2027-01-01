import { describe, expect, it } from "vitest";
import { citationMeta, readableLocator, shownLocator, tidySnippet } from "@/lib/citation-text";

describe("tidySnippet (운하 2026-12-13)", () => {
  it("turns an old raw table snippet into plain text without the title", () => {
    // The live [1] case: the first 120 raw characters of a Word table chunk.
    // 실제 [1] 사례: 워드 표 청크의 앞 120자 원문.
    const raw =
      "|  |\n| --- |\n| 동아리 성격과 매체 소개 |\n| ‘다정’은 성균관대학교 명륜 유일한 커피 차 동아리로, 우리의 일상과 가장 가까운 음료인 커피와 차로 성균관대 학우들이 바쁜 일상 속 다양하고도 비슷한 사람들을 만나며 여유를 되찾는 힐링 동아리입니다.";
    const old = raw.slice(0, 120);
    const text = tidySnippet(old, "동아리 성격과 매체 소개.docx");
    expect(text.startsWith("‘다정’은 성균관대학교 명륜 유일한 커피 차 동아리로")).toBe(true);
    expect(text).not.toMatch(/\||---|동아리 성격과 매체 소개/);
    expect(text.endsWith("…")).toBe(true);
  });

  it("drops marks, links and lone bold, keeps masked numbers", () => {
    expect(tidySnippet("## 회비\n- **학기당** 3만 원, [안내](https://x.test)", "a.md")).toBe(
      "회비 학기당 3만 원, 안내",
    );
    expect(tidySnippet("**잘린 강조 010-**-1234 끝", "a.md")).toBe("잘린 강조 010-**-1234 끝");
  });

  it("leaves a new plain snippet as it is", () => {
    expect(tidySnippet("…정기활동은 매주 금요일입니다.", "a.md")).toBe("…정기활동은 매주 금요일입니다.");
  });
});

describe("citation meta", () => {
  it("hides the bare sec locator and empty parts", () => {
    expect(shownLocator("sec")).toBe("");
    expect(shownLocator("p.3")).toBe("p.3");
    expect(citationMeta("행정/재등록", "sec", "2020")).toBe("행정/재등록 · 2020");
    expect(citationMeta("지식/다도-다례", "slide: 3", null)).toBe("지식/다도-다례 · 슬라이드 3");
    expect(citationMeta("행정/회칙", "p.3", "2026-2")).toBe("행정/회칙 · 3쪽 · 2026-2");
  });

  it("says a place the way a reader would", () => {
    expect(readableLocator("p.3")).toBe("3쪽");
    expect(readableLocator("slide:2")).toBe("슬라이드 2");
    expect(readableLocator("sheet:가상 예산")).toBe("가상 예산 시트");
    expect(readableLocator("sheet")).toBe("시트");
    expect(readableLocator("sec")).toBe("");
    expect(readableLocator(null)).toBe("");
    // An unknown shape is shown as it is rather than guessed.
    // 모르는 모양은 짐작하지 않고 그대로 보여 준다.
    expect(readableLocator("가상 위치")).toBe("가상 위치");
  });
});
