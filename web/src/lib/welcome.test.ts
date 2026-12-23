import { describe, expect, it } from "vitest";
import { rootDestination, welcomeDayKey, welcomeSeenCookie, WELCOME_COOKIE } from "./welcome";

describe("welcomeDayKey", () => {
  it("uses the Korean date, not the server's", () => {
    // 2026-12-23 14:59 UTC is 23:59 in Korea; 15:01 UTC is already the next day there.
    // UTC 14:59는 한국 23:59, UTC 15:01은 한국에선 이미 다음 날.
    expect(welcomeDayKey(new Date("2026-12-23T14:59:00Z"))).toBe("2026-12-23");
    expect(welcomeDayKey(new Date("2026-12-23T15:01:00Z"))).toBe("2026-12-24");
  });

  it("pads month and day", () => {
    expect(welcomeDayKey(new Date("2027-01-04T03:00:00Z"))).toBe("2027-01-04");
  });
});

describe("rootDestination", () => {
  it("sends signed-out visitors to sign in, whatever the cookie says", () => {
    expect(rootDestination(false, undefined, "2026-12-23")).toBe("/login");
    expect(rootDestination(false, "2026-12-23", "2026-12-23")).toBe("/login");
  });

  it("shows the welcome page on the day's first open", () => {
    expect(rootDestination(true, undefined, "2026-12-23")).toBe("/welcome");
    expect(rootDestination(true, "2026-12-22", "2026-12-23")).toBe("/welcome");
  });

  it("goes straight to chat once today's welcome was shown", () => {
    expect(rootDestination(true, "2026-12-23", "2026-12-23")).toBe("/chat");
  });
});

describe("welcomeSeenCookie", () => {
  it("stores today's date for the whole site, Secure only over HTTPS", () => {
    const plain = welcomeSeenCookie("2026-12-23", false);
    expect(plain).toBe(`${WELCOME_COOKIE}=2026-12-23; Path=/; Max-Age=172800; SameSite=Lax`);
    expect(welcomeSeenCookie("2026-12-23", true)).toBe(`${plain}; Secure`);
  });
});
