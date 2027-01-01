import { SharedFileCard } from "@/components/files/shared-files-shelf";
import type { SharedFile } from "@/types/files";

// Shared files the cited notes name, as the same cards 자료 shows (운하 2027-01-01).
// The answer keeps only ids; a file that is no longer shared is not in `files`, so its
// card is gone from old answers too.
// 인용된 노트에 이름이 적힌 공유 파일을 자료와 같은 카드로 보인다 (운하 2027-01-01).
// 답에는 id만 있다. 공유를 멈춘 파일은 `files`에 없으므로 지난 답에서도 카드가 사라진다.
export function AnswerFiles({ ids, files }: { ids: string[]; files: SharedFile[] }) {
  const shown = ids.flatMap((id) => files.find((file) => file.id === id) ?? []);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-micro text-taupe">자료에 나온 공유 파일</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {shown.map((file) => (
          <SharedFileCard key={file.id} file={file} />
        ))}
      </ul>
    </div>
  );
}
