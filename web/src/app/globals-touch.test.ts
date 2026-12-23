import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("touch-screen fields (운하 2026-12-23, iPhone check)", () => {
  it("are 16px on touch screens, so iPhone Safari does not zoom the page on focus", () => {
    const at = css.indexOf("@media (pointer: coarse) {\n  input:not(");
    expect(at).toBeGreaterThan(-1);
    const block = css.slice(at, css.indexOf("}\n}", at));
    expect(block).toContain("textarea");
    expect(block).toContain("select");
    expect(block).toContain("font-size: 16px");
  });

  it("sit outside every @layer, so size utilities like text-sm cannot win", () => {
    // Brace depth where the rule starts: 0 means no open @layer (or any block) around it.
    // 규칙이 시작하는 곳의 중괄호 깊이: 0이면 둘러싼 @layer(나 다른 블록)가 없다.
    const before = css.slice(0, css.indexOf("@media (pointer: coarse) {\n  input:not("));
    const depth = (before.match(/{/g)?.length ?? 0) - (before.match(/}/g)?.length ?? 0);
    expect(depth).toBe(0);
  });
});
