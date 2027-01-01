import { isExecutive } from "@/lib/roles";
import { getAccessToken } from "@/lib/server-token";
import type { Role } from "@/types/admin";

const API_BASE_URL = process.env.API_BASE_URL ?? "http://api:8000";

// Whether this account gets the 회의록 page (ADR-048): the api switch is on and the role is
// 집행부 or above. Any failure means no page, so an older api simply shows no menu entry.
// 이 계정에 회의록 페이지를 보일지 (ADR-048): api 스위치가 켜져 있고 집행부 이상일 때. 실패하면
// 보이지 않는다. 그래서 옛 api와 붙으면 메뉴가 없을 뿐이다.
export async function getMinutesEnabled(role: Role | null): Promise<boolean> {
  if (role === null || !isExecutive(role)) return false;
  const token = await getAccessToken();
  if (!token) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/minutes/status`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return false;
    return ((await res.json()) as { enabled?: unknown }).enabled === true;
  } catch {
    return false;
  }
}
