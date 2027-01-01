import { ChevronDown, Download } from "lucide-react";

import { budgetFileUrl, extLabel, formatBytes, periodLabel } from "@/lib/files-view";
import { cn } from "@/lib/utils";
import type { BudgetFile } from "@/types/files";
import { FormatIcon, SHEET } from "./file-bits";

// Receipts and ledgers for 기획부 and 총무부 (운하 2027-01-01). Folded at first so the list
// below stays near the top; each row is the download link itself. The parent renders it only
// when the api sent files, so other departments never see the heading.
// 기획부와 총무부가 보는 영수증·장부 (운하 2027-01-01). 아래 목록이 밀려나지 않게 처음엔 접어
// 두고, 줄 자체가 내려받기 링크다. api가 파일을 보냈을 때만 부모가 그리므로 다른 부서에는
// 제목도 보이지 않는다.
export function BudgetFilesSection({ files }: { files: BudgetFile[] }) {
  return (
    <details className={cn("group/budget overflow-hidden", SHEET)}>
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-body font-bold text-ink">
            예산·회계 파일 <span className="font-medium text-mocha tabular-nums">{files.length}개</span>
          </span>
          <span className="text-caption text-mocha">
            기획부·총무부·회장·운영자만 봅니다. 개인정보가 들어 있어 AI 답에는 쓰지 않습니다.
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 text-mocha group-open/budget:rotate-180 motion-safe:transition-transform"
        />
      </summary>
      <ul className="border-t border-primary-soft/70">
        {files.map((file) => (
          <BudgetRow key={file.id} file={file} />
        ))}
      </ul>
    </details>
  );
}

function BudgetRow({ file }: { file: BudgetFile }) {
  const kind = file.category.split("/").pop();
  const meta = [periodLabel(file.semester), kind, extLabel(file.name), formatBytes(file.size)]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="border-b border-primary-soft/60 last:border-b-0">
      <a
        href={budgetFileUrl(file.id)}
        download
        className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-primary-soft/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <FormatIcon name={file.name} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-body-sm font-medium wrap-anywhere text-ink">{file.name}</span>
          <span className="text-caption text-mocha tabular-nums">{meta}</span>
        </span>
        <Download aria-hidden className="size-4 shrink-0 text-primary" />
        <span className="sr-only">내려받기</span>
      </a>
    </li>
  );
}
