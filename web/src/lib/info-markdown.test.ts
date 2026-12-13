import { describe, expect, it } from "vitest";
import { HEADING_MARK, LIST_MARK, markLines } from "@/lib/info-markdown";

describe("markLines (추가 정보 helpers, 2026-12-13)", () => {
  it("marks the cursor's line and puts the cursor at its end", () => {
    const text = "첫 줄\n회비\n끝";
    const at = text.indexOf("회비") + 1;
    expect(markLines(text, at, at, HEADING_MARK)).toEqual({ text: "첫 줄\n### 회비\n끝", start: 10, end: 10 });
  });

  it("marks an empty box and the first line", () => {
    expect(markLines("", 0, 0, LIST_MARK).text).toBe("- ");
    expect(markLines("\n둘째", 0, 0, LIST_MARK).text).toBe("- \n둘째");
  });

  it("marks every selected line, but not a line the selection only reaches", () => {
    const text = "가\n나\n다";
    expect(markLines(text, 0, 4, LIST_MARK).text).toBe("- 가\n- 나\n다");
  });

  it("swaps an existing mark instead of stacking it", () => {
    expect(markLines("- 회비", 0, 0, HEADING_MARK).text).toBe("### 회비");
    expect(markLines("## 회비", 2, 2, LIST_MARK).text).toBe("- 회비");
  });
});
