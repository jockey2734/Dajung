// Name shown for an account (plan I-2, owner decision 2026-12-06): the nickname
// when set, else the real name. Admin screens keep the real name and add the
// nickname, so typos in the real name stay visible to the owner.
// 계정에 보이는 이름 (계획 I-2, 운하 결정 2026-12-06): 별명이 있으면 별명, 없으면
// 실명. 관리자 화면은 실명을 유지하고 별명을 덧붙여 owner가 실명 오타를 볼 수 있다.
export interface NamedAccount {
  name: string;
  nickname?: string | null;
}

export function displayName(account: NamedAccount, view: "self" | "admin" = "self"): string {
  const nickname = account.nickname?.trim();
  if (!nickname) return account.name;
  return view === "admin" ? `${account.name} (${nickname})` : nickname;
}
