"use client";

import { ChevronDown, Mic } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { VOICE_LANG_LABEL, type VoiceLang } from "@/lib/use-voice-input";

// The spoken language for voice input, on the quiet line under the chat box (운하
// 2027-01-02): named "음성", so nobody reads it as the answer's language. Korean by default.
// 입력창 아래 조용한 줄의 음성 입력 언어 (운하 2027-01-02): "음성"이라고 적어 답변 언어로
// 읽히지 않게 한다. 기본은 한국어.
export function VoiceLangMenu({
  lang,
  onChange,
  disabled = false,
}: {
  lang: VoiceLang;
  onChange: (lang: VoiceLang) => void;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={`음성 입력 언어: ${VOICE_LANG_LABEL[lang]}`}
        className="inline-flex items-center gap-1 rounded-sm hover:text-ink focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60 pointer-coarse:min-h-8"
      >
        <Mic className="size-3" aria-hidden />
        음성 {VOICE_LANG_LABEL[lang]}
        <ChevronDown className="size-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto">
        <DropdownMenuLabel className="text-micro text-taupe">말할 언어</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={lang} onValueChange={(value) => onChange(value === "en" ? "en" : "ko")}>
          {(Object.keys(VOICE_LANG_LABEL) as VoiceLang[]).map((code) => (
            <DropdownMenuRadioItem key={code} value={code} className="pointer-coarse:min-h-10">
              {VOICE_LANG_LABEL[code]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
