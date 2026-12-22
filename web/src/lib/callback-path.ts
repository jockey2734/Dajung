// Where to go after login: only a path on this site, never another origin.
// 로그인 후 갈 곳: 이 사이트의 경로만 허용하고 다른 출처로는 보내지 않는다.

// The site root, which picks the once-a-day welcome page or chat (src/lib/welcome.ts).
// 사이트 첫 주소. 하루 한 번 첫 화면이나 채팅을 고른다 (src/lib/welcome.ts).
const FALLBACK = "/";
// Placeholder origin for parsing relative paths; never navigated to.
// 상대 경로 파싱용 자리표시 출처 — 실제로 이동하지 않는다.
const PARSE_BASE = "http://callback.invalid";

/**
 * Reduce a callbackUrl to its path, query and hash on this site.
 *
 * callbackUrl을 이 사이트의 경로·쿼리·해시로 줄인다.
 * Any host is dropped: the dev middleware writes http://0.0.0.0:3000/..., which a
 * browser cannot open, and a crafted link must not send users to another site.
 * 호스트는 모두 버린다 — dev 미들웨어는 브라우저가 열 수 없는 http://0.0.0.0:3000/...을
 * 쓰고, 조작된 링크가 사용자를 다른 사이트로 보내서도 안 된다.
 */
export function safeCallbackPath(raw: string | null): string {
  if (!raw) return FALLBACK;
  let url: URL;
  try {
    url = new URL(raw, PARSE_BASE);
  } catch {
    return FALLBACK;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return FALLBACK;
  // "//host" would be read as another origin when navigated to.
  // "//host"는 이동할 때 다른 출처로 해석된다.
  if (url.pathname.startsWith("//")) return FALLBACK;
  return `${url.pathname}${url.search}${url.hash}`;
}
