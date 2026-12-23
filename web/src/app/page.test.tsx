import { beforeEach, describe, expect, it, vi } from "vitest";
import { welcomeDayKey, WELCOME_COOKIE } from "@/lib/welcome";

const authMock = vi.fn();
const cookieValue = vi.fn<() => string | undefined>();
const redirectMock = vi.fn();

vi.mock("@/auth", () => ({ auth: () => authMock() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === WELCOME_COOKIE ? cookieValue() : undefined;
      return value === undefined ? undefined : { name, value };
    },
  }),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirectMock(to) }));

const { default: RootPage } = await import("./page");

beforeEach(() => {
  authMock.mockReset();
  cookieValue.mockReset();
  redirectMock.mockReset();
});

describe("site root", () => {
  it("sends signed-out visitors to sign in", async () => {
    authMock.mockResolvedValue(null);
    await RootPage();
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });

  it("shows members the welcome page on the day's first open", async () => {
    authMock.mockResolvedValue({ user: { email: "test@example.com" } });
    cookieValue.mockReturnValue("2000-01-01");
    await RootPage();
    expect(redirectMock).toHaveBeenCalledWith("/welcome");
  });

  it("sends members straight to chat once today's welcome was shown", async () => {
    authMock.mockResolvedValue({ user: { email: "test@example.com" } });
    cookieValue.mockReturnValue(welcomeDayKey());
    await RootPage();
    expect(redirectMock).toHaveBeenCalledWith("/chat");
  });
});
