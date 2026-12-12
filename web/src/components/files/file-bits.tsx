import { FileSpreadsheet, FileText, LockKeyhole, NotebookText, Presentation, type LucideIcon } from "lucide-react";

import { docTypeLabel } from "@/lib/doc-types";
import { fileFormat, type FileFormat } from "@/lib/files-view";
import { cn } from "@/lib/utils";

// Small pieces shared by the 자료 list and its preview panel (2026-12-13).
// 자료 목록과 미리 보기 창이 같이 쓰는 작은 조각들 (2026-12-13).

const FORMATS: Record<FileFormat, { icon: LucideIcon; tint: string; label: string }> = {
  pdf: { icon: FileText, tint: "bg-[#FBE7E4] text-[#B4412F]", label: "PDF" },
  word: { icon: FileText, tint: "bg-[#E3ECF8] text-[#2F5D9A]", label: "문서" },
  sheet: { icon: FileSpreadsheet, tint: "bg-[#E1F1E8] text-[#2E7350]", label: "표" },
  slides: { icon: Presentation, tint: "bg-[#FBEEDB] text-[#A2600F]", label: "발표 자료" },
  note: { icon: NotebookText, tint: "bg-[#E6EAF0] text-[#3B5266]", label: "정리 노트" },
  text: { icon: FileText, tint: "bg-surface text-taupe", label: "텍스트" },
  other: { icon: FileText, tint: "bg-surface text-taupe", label: "파일" },
};

export function FormatIcon({ name, className }: { name: string; className?: string }) {
  const format = FORMATS[fileFormat(name)];
  const Icon = format.icon;
  return (
    <span
      title={format.label}
      className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", format.tint, className)}
    >
      <Icon aria-hidden className="size-4" />
      <span className="sr-only">{format.label}</span>
    </span>
  );
}

const TYPE_TINTS: Record<string, string> = {
  budget: "bg-[#FBEEDB] text-[#8A520E]",
  handover: "bg-[#E3ECF8] text-[#2F5D9A]",
  admin_doc: "bg-[#E6EAF0] text-[#3B5266]",
  minutes: "bg-[#EEE7F6] text-[#5B4A86]",
  meeting: "bg-[#EEE7F6] text-[#5B4A86]",
  tea_knowledge: "bg-tea-green-soft text-tea-green",
  coffee_knowledge: "bg-[#F1E4D3] text-espresso",
  operation_rule: "bg-[#FBE7E4] text-[#9A3B2C]",
};

export function TypePill({ docType }: { docType: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 rounded-full px-2 py-0.5 text-caption-bold whitespace-nowrap",
        TYPE_TINTS[docType] ?? "bg-surface text-mocha",
      )}
    >
      {docTypeLabel(docType)}
    </span>
  );
}

export function RestrictedBadge() {
  return (
    <span
      aria-label="제한 자료"
      className="inline-flex h-6 items-center gap-1 rounded-full border border-primary/25 bg-primary-soft px-2 text-caption-bold text-primary"
      title="민감 정보가 있어 일부만 볼 수 있는 자료입니다"
    >
      <LockKeyhole className="h-3 w-3" aria-hidden="true" />
      제한
    </span>
  );
}
