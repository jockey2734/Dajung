import { afterEach, describe, expect, it, vi } from "vitest";
import { getSupportContact, telHref } from "./support";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("telHref", () => {
  it("dials a Korean mobile number in international form", () => {
    expect(telHref("010-1234-5678")).toBe("tel:+821012345678");
    expect(telHref("+82 10-1234-5678")).toBe("tel:+821012345678");
    expect(telHref("+82 010-1234-5678")).toBe("tel:+821012345678");
  });

  it("gives no link for an empty number", () => {
    expect(telHref("")).toBeNull();
    expect(telHref(" - ")).toBeNull();
  });
});

describe("getSupportContact", () => {
  it("reads the contact from the server environment", () => {
    vi.stubEnv("SUPPORT_NAME", "테스트학과 00학번 홍길동");
    vi.stubEnv("SUPPORT_EMAIL", "help@example.com");
    vi.stubEnv("SUPPORT_PHONE", "010-1234-5678");
    vi.stubEnv("SUPPORT_ISSUES_URL", "https://example.com/issues");

    expect(getSupportContact()).toEqual({
      name: "테스트학과 00학번 홍길동",
      email: "help@example.com",
      phone: "010-1234-5678",
      issuesUrl: "https://example.com/issues",
    });
  });

  it("drops blank fields, and is null when nothing is set", () => {
    vi.stubEnv("SUPPORT_NAME", "");
    vi.stubEnv("SUPPORT_EMAIL", "help@example.com");
    vi.stubEnv("SUPPORT_PHONE", "  ");
    vi.stubEnv("SUPPORT_ISSUES_URL", "");
    expect(getSupportContact()).toEqual({
      name: null,
      email: "help@example.com",
      phone: null,
      issuesUrl: null,
    });

    vi.stubEnv("SUPPORT_EMAIL", "");
    expect(getSupportContact()).toBeNull();
  });
});
