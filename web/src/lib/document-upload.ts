import type { DocumentUploadOut } from "@/types/admin";

// Library uploads (POST /admin/docs). Staff may upload too (ADR-034, 2026-12-10),
// so a 403 here is an ordinary error message, not a redirect out of the page the
// way the admin tabs escalate.
// 자료 업로드 (POST /admin/docs). 집행부도 올릴 수 있으므로 (ADR-034, 2026-12-10)
// 여기의 403은 관리자 탭처럼 페이지 밖으로 보내지 않고 오류 문구로만 보인다.

const FALLBACK = "요청을 처리하지 못했습니다.";

async function errorMessage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;
  return body?.error?.message ?? FALLBACK;
}

// Folders this account may upload to; the API already hides knowledge/ from
// staff and 사건사고 from everyone — 사건사고 is filtered again as a second layer.
// 이 계정이 올릴 수 있는 폴더. API가 이미 집행부에게 knowledge/를, 모두에게
// 사건사고를 숨긴다 — 사건사고는 두 번째 방어로 여기서 한 번 더 거른다.
export async function listUploadFolders(): Promise<string[]> {
  const res = await fetch("/api/admin/docs/folders");
  if (!res.ok) throw new Error(await errorMessage(res));
  const list = (await res.json()) as string[];
  return list.filter((name) => name !== "사건사고").sort();
}

export async function uploadDocument(folder: string, file: File): Promise<DocumentUploadOut> {
  const form = new FormData();
  form.append("folder", folder);
  form.append("file", file);
  const res = await fetch("/api/admin/docs", { method: "POST", body: form });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as DocumentUploadOut;
}
