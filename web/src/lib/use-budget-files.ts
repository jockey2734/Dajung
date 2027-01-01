"use client";

import { useEffect, useState } from "react";

import type { BudgetFile, BudgetFileListResponse } from "@/types/files";

// 예산·회계 파일 on 자료 (운하 2027-01-01). The api sends an empty list to other departments,
// and any failure only leaves the section out, like the 공유 파일 shelf.
// 자료의 예산·회계 파일 (운하 2027-01-01). api가 다른 부서에는 빈 목록을 보내고, 실패하면
// 공유 파일 칸처럼 이 칸만 빠진다.
export function useBudgetFiles(enabled: boolean): BudgetFile[] {
  const [files, setFiles] = useState<BudgetFile[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let ignore = false;
    fetch("/api/budget-files")
      .then(async (response) => (response.ok ? ((await response.json()) as BudgetFileListResponse) : null))
      .then((data) => {
        if (!ignore && Array.isArray(data?.files)) setFiles(data.files);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [enabled]);
  return files;
}
