"use client";

import { createContext, useContext } from "react";
import type { Role } from "@/types/admin";

// The live /auth/me role for client components (the (app) layout provides it).
// null = /auth/me failed: show everything and let the API decide.
// 클라이언트 컴포넌트용 /auth/me 실값 역할 ((app) 레이아웃이 내려 준다).
// null = /auth/me 실패: 다 보여 주고 API가 판단하게 둔다.
const RoleContext = createContext<Role | null>(null);
// Whether personal memory is on (/auth/me memory_enabled); null when unknown.
// 개인 메모리가 켜져 있는지 (/auth/me memory_enabled). 모르면 null.
const MemoryContext = createContext<boolean | null>(null);
// Whether the privacy consent is done, so a first-use tutorial never opens over the
// consent sheet (one dialog at a time, 운하 brief 2026-12-23). Defaults to true for
// trees rendered outside the (app) layout.
// 개인정보 동의를 마쳤는지. 첫 사용 튜토리얼이 동의 창 위에 뜨지 않게 한다 (창은 한 번에
// 하나, 운하 브리프 2026-12-23). (app) 레이아웃 밖에서 그린 트리는 true.
const ConsentContext = createContext<boolean>(true);

export function RoleProvider({
  role,
  memoryEnabled = null,
  consented = true,
  children,
}: {
  role: Role | null;
  memoryEnabled?: boolean | null;
  consented?: boolean;
  children: React.ReactNode;
}) {
  return (
    <RoleContext.Provider value={role}>
      <MemoryContext.Provider value={memoryEnabled}>
        <ConsentContext.Provider value={consented}>{children}</ConsentContext.Provider>
      </MemoryContext.Provider>
    </RoleContext.Provider>
  );
}

export function useRole(): Role | null {
  return useContext(RoleContext);
}

export function useMemoryEnabled(): boolean | null {
  return useContext(MemoryContext);
}

export function useConsented(): boolean {
  return useContext(ConsentContext);
}
