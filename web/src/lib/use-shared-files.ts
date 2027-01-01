"use client";

import { useEffect, useState } from "react";

import type { SharedFile, SharedFileListResponse } from "@/types/files";

// Shared files for 집행부 and up: the 공유 파일 shelf on 자료 and the cards under a chat
// answer. `refresh` asks again when it changes (a new answer names a file shared since).
// 집행부 이상에게 보이는 공유 파일: 자료의 공유 파일 칸과 채팅 답 아래 카드.
// `refresh`가 바뀌면 다시 묻는다 (새 답이 그 사이 공유된 파일을 적었을 때).
//
// The 공유 파일 shelf on 자료 (ADR-042, 운하 2026-12-25). Any failure — an older API, a
// 403, the network — only leaves the shelf out: the list below is the page's real job.
// 자료의 공유 파일 칸 (ADR-042, 운하 2026-12-25). 옛 API·403·네트워크 같은 실패는 칸만
// 빼고 지나간다: 이 페이지의 본래 일은 아래 목록이다.
export function useSharedFiles(enabled: boolean, refresh = ""): SharedFile[] {
  const [files, setFiles] = useState<SharedFile[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let ignore = false;
    fetch("/api/shared-files")
      .then(async (response) => (response.ok ? ((await response.json()) as SharedFileListResponse) : null))
      .then((data) => {
        if (!ignore && Array.isArray(data?.files)) setFiles(data.files);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [enabled, refresh]);
  return files;
}
