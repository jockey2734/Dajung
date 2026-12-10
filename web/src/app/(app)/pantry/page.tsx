import { PantryClient } from "@/components/pantry/pantry-client";
import { canEditPantry } from "@/lib/roles";
import { getMe } from "@/lib/server-me";

// Every account sees the 찻장 (ADR-034, 2026-12-10). Edit controls follow the live
// /auth/me row: executives, or a member given the 찻장 편집 switch.
// 모든 계정이 찻장을 본다 (ADR-034, 2026-12-10). 편집 버튼은 /auth/me 실값을 따른다:
// 집행부, 또는 찻장 편집 스위치를 받은 일반 부원.
export default async function PantryPage() {
  const me = await getMe();
  return (
    <main className="flex flex-1 flex-col overflow-y-auto bg-page">
      <PantryClient canEdit={canEditPantry(me)} />
    </main>
  );
}
