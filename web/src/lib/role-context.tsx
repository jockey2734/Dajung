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

export function RoleProvider({
  role,
  memoryEnabled = null,
  children,
}: {
  role: Role | null;
  memoryEnabled?: boolean | null;
  children: React.ReactNode;
}) {
  return (
    <RoleContext.Provider value={role}>
      <MemoryContext.Provider value={memoryEnabled}>{children}</MemoryContext.Provider>
    </RoleContext.Provider>
  );
}

export function useRole(): Role | null {
  return useContext(RoleContext);
}

export function useMemoryEnabled(): boolean | null {
  return useContext(MemoryContext);
}
