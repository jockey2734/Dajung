// Who to contact when something breaks, read from the server environment at
// request time. The repo is public, so real values live only in the server's
// .env (compose passes SUPPORT_* to the web container) — never in git.
// 문제가 생겼을 때 연락할 곳. 요청 시점에 서버 환경변수에서 읽는다. 저장소가
// 공개라 실제 값은 서버 .env에만 둔다 (compose가 SUPPORT_*를 web 컨테이너에
// 넘긴다) — git에는 절대 넣지 않는다.

export interface SupportContact {
  // One display line, e.g. department · year · name.
  // 한 줄 표시, 예: 학과 · 학번 · 이름.
  name: string | null;
  email: string | null;
  phone: string | null;
  issuesUrl: string | null;
}

function read(key: string): string | null {
  const value = process.env[key]?.trim();
  return value ? value : null;
}

// null when nothing is configured, so the guide can show a fallback line.
// 아무것도 설정되지 않으면 null — 안내 페이지가 대체 문구를 보인다.
export function getSupportContact(): SupportContact | null {
  const contact: SupportContact = {
    name: read("SUPPORT_NAME"),
    email: read("SUPPORT_EMAIL"),
    phone: read("SUPPORT_PHONE"),
    issuesUrl: read("SUPPORT_ISSUES_URL"),
  };
  return Object.values(contact).some((value) => value !== null) ? contact : null;
}

// A Korean number shown as 010-…, dialled as +82 10… so it works from abroad too.
// 010-… 으로 보이는 한국 번호를 +82 10… 으로 건다 — 해외에서도 걸린다.
export function telHref(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (phone.trim().startsWith("+")) {
    if (!digits.startsWith("82")) return `tel:+${digits}`;
    digits = digits.slice(2);
  }
  return `tel:+82${digits.replace(/^0/, "")}`;
}
