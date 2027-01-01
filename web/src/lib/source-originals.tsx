"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import type { FileEntry, FileListResponse, FilePreview } from "@/types/files";

// The original behind a cited source, for the source cards in chat (운하 2027-01-01).
// A citation carries only the file name, so the name is looked up in the 자료 list, and the
// file's own preview says whether the original may go out (ADR-042). Nothing is asked until
// a card opens, and the api checks the permission again on the download itself.
// 채팅 근거 카드에서 받는, 인용된 자료의 원본 (운하 2027-01-01).
// 인용에는 파일 이름만 있어서 자료 목록에서 이름으로 찾고, 내보내도 되는지는 그 파일의
// 미리 보기가 알려 준다 (ADR-042). 카드를 열기 전에는 아무것도 묻지 않고, 내려받을 때
// api가 권한을 다시 확인한다.

// The doc id to download, or null when there is nothing to offer.
// 내려받을 문서 id. 내놓을 것이 없으면 null.
type FindOriginal = (sourceFile: string) => Promise<string | null>;

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.json()) as T;
}

export function createOriginalFinder(): FindOriginal {
  let list: Promise<FileEntry[]> | null = null;
  const found = new Map<string, Promise<string | null>>();

  async function look(sourceFile: string): Promise<string | null> {
    list ??= getJson<FileListResponse>("/api/files").then((data) => data.files);
    const matches = (await list).filter((file) => file.source_file === sourceFile);
    // Two files with one name: no button rather than the wrong file.
    // 이름이 같은 파일이 둘이면 엉뚱한 파일을 주느니 버튼을 내지 않는다.
    if (matches.length !== 1 || matches[0].curated) return null;
    const docId = matches[0].doc_id;
    const preview = await getJson<FilePreview>(`/api/files/${encodeURIComponent(docId)}`);
    return !preview.locked && preview.downloadable ? docId : null;
  }

  return (sourceFile) => {
    const known = found.get(sourceFile);
    if (known) return known;
    const answer = look(sourceFile).catch(() => {
      // A failure only leaves the button out; the next opened card asks again.
      // 실패하면 버튼만 빠진다. 다음에 카드를 열 때 다시 묻는다.
      list = null;
      found.delete(sourceFile);
      return null;
    });
    found.set(sourceFile, answer);
    return answer;
  };
}

const OriginalsContext = createContext<FindOriginal | null>(null);

// Wraps the chat's messages. Off for normal members (ADR-034): their cards never ask.
// Cards outside it (이용 안내 example, 피드백 tab) offer no original.
// 채팅 메시지를 감싼다. 일반 부원에게는 꺼 둔다 (ADR-034): 그들의 카드는 묻지도 않는다.
// 이 밖의 카드(이용 안내 예시, 피드백 탭)에는 원본이 없다.
export function SourceOriginalsProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const find = useMemo(() => (enabled ? createOriginalFinder() : null), [enabled]);
  return <OriginalsContext.Provider value={find}>{children}</OriginalsContext.Provider>;
}

export function useSourceOriginal(sourceFile: string): string | null {
  const find = useContext(OriginalsContext);
  const [docId, setDocId] = useState<string | null>(null);
  useEffect(() => {
    if (!find) return;
    let ignore = false;
    void find(sourceFile).then((id) => {
      if (!ignore) setDocId(id);
    });
    return () => {
      ignore = true;
    };
  }, [find, sourceFile]);
  return find ? docId : null;
}
