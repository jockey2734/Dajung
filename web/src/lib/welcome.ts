// Once-a-day welcome page (운하 brief, 2026-12-23): the first open of each Korean day
// after sign-in shows /welcome once; later opens that day go straight to chat. Each
// device remembers the day it last showed the page in a cookie, nothing on the server.
// 하루 한 번 첫 화면 (운하 브리프, 2026-12-23): 로그인 뒤 한국 날짜로 그날 처음 열면
// /welcome을 한 번 보여 주고, 그날 다음부터는 바로 채팅으로 간다. 기기마다 마지막으로
// 보여 준 날을 쿠키에 기억하고, 서버에는 남기지 않는다.

export const WELCOME_COOKIE = "dajung_welcome_day";
// Two days: long enough to compare with today, short enough to clean itself up.
// 이틀: 오늘과 비교하기엔 충분하고, 저절로 지워질 만큼 짧다.
export const WELCOME_COOKIE_MAX_AGE = 60 * 60 * 24 * 2;

// en-CA formats dates as YYYY-MM-DD; the zone pins the day to Korea whatever the
// server's own time zone is.
// en-CA는 날짜를 YYYY-MM-DD로 쓴다. 시간대를 고정해 서버 시간대와 상관없이 한국 날짜를 쓴다.
const KOREAN_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Today's Korean date as YYYY-MM-DD.
 *
 * 오늘의 한국 날짜를 YYYY-MM-DD로 돌려준다.
 */
export function welcomeDayKey(now: Date = new Date()): string {
  return KOREAN_DAY.format(now);
}

export type RootDestination = "/login" | "/welcome" | "/chat";

/**
 * Where the site root sends a visitor: sign-in when signed out, the welcome page on the
 * day's first open, chat otherwise.
 *
 * 사이트 첫 주소가 보낼 곳: 로그아웃이면 로그인, 그날 처음이면 첫 화면, 아니면 채팅.
 */
export function rootDestination(
  signedIn: boolean,
  seenDay: string | undefined,
  today: string,
): RootDestination {
  if (!signedIn) return "/login";
  return seenDay === today ? "/chat" : "/welcome";
}

/**
 * The cookie string that marks today's welcome as seen on this device.
 *
 * 이 기기에서 오늘 첫 화면을 봤다고 적는 쿠키 문자열.
 */
export function welcomeSeenCookie(today: string, secure: boolean): string {
  const parts = [
    `${WELCOME_COOKIE}=${today}`,
    "Path=/",
    `Max-Age=${WELCOME_COOKIE_MAX_AGE}`,
    "SameSite=Lax",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
