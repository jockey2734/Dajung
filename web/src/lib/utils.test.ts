import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FONT_SIZES, cn } from "./utils";

// cn() used to drop our custom font sizes next to a text colour (2026-12-15).
// cn()이 글자 색 옆의 우리 글자 크기를 지우던 버그 (2026-12-15).
describe("cn font sizes", () => {
  it("keeps a custom size next to a colour", () => {
    expect(cn("text-body-sm text-ink")).toBe("text-body-sm text-ink");
    expect(cn("text-caption", "text-mocha")).toBe("text-caption text-mocha");
  });

  it("still lets a later size or colour win", () => {
    expect(cn("text-caption text-body-sm")).toBe("text-body-sm");
    expect(cn("text-sm text-micro")).toBe("text-micro");
    expect(cn("text-ink text-mocha")).toBe("text-mocha");
  });

  it("knows every --text-* size in globals.css", () => {
    const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");
    const sizes = [...css.matchAll(/^\s*--text-([a-z0-9-]+):/gm)]
      .map((match) => match[1])
      .filter((name) => !name.includes("--"));
    expect(new Set(sizes)).toEqual(new Set(FONT_SIZES));
  });
});
