"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ImagePlus, Loader2, Paperclip, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { COMPOSER_ICON_BUTTON, RecordingBar, VoiceButton } from "@/components/chat/voice-button";
import { VoiceLangMenu } from "@/components/chat/voice-lang-menu";
import { useMemoryEnabled } from "@/lib/role-context";
import { VOICE_LANG_LABEL, useVoiceInput, type VoiceInput } from "@/lib/use-voice-input";
import { cn } from "@/lib/utils";
import type { AttachmentChip } from "@/lib/chat-types";

// webapp-plan §4.2: pdf/docx/xlsx/pptx/md/txt/image, matching
// api/app/routes/uploads.py's _ALLOWED_MIME exactly.
const ACCEPT = ".pdf,.docx,.pptx,.xlsx,.md,.txt,image/jpeg,image/png";
// Members attach pictures only (ADR-034, 2026-12-10).
// 일반 부원은 사진만 첨부한다 (ADR-034, 2026-12-10).
const ACCEPT_PICTURES = "image/jpeg,image/png";

export function ChatComposer({
  attachments,
  onAttach,
  onRemoveAttachment,
  remaining,
  busy,
  onSend,
  prefill,
  canAttach = true,
  picturesOnly = false,
  attaching = false,
  centered = false,
}: {
  attachments: AttachmentChip[];
  onAttach: (files: FileList) => void;
  onRemoveAttachment: (id: string) => void;
  // null = no daily cap (owner account).
  // null = 일일 한도 없음 (owner 계정).
  // undefined = not known yet (shows nothing); null = no daily cap.
  // undefined = 아직 모름 (표시 안 함), null = 하루 제한 없음.
  remaining: number | null | undefined;
  // This chat's answer is still being written: typing stays open, sending waits
  // (one answer at a time per chat; other chats and a new chat are free).
  // 이 대화의 답을 아직 쓰는 중: 입력은 열어 두고 보내기만 기다린다 (대화마다 답은
  // 한 번에 하나, 다른 대화와 새 채팅은 자유).
  busy?: boolean;
  onSend: (text: string) => void;
  // webapp-spec S12: example-card click fills the composer + focuses it
  // without sending. A fresh object reference per pick (even for repeated
  // text) is what re-triggers the effect below.
  prefill?: { text: string } | null;
  canAttach?: boolean;
  // Members get a picture-only button; the API refuses anything else (ADR-034).
  // 일반 부원은 사진 전용 버튼. 그 밖은 API가 거절한다 (ADR-034).
  picturesOnly?: boolean;
  // An upload is still being read; sending waits so the attachment is not lost.
  // 첨부를 아직 읽는 중. 첨부가 빠지지 않게 보내기를 기다린다.
  attaching?: boolean;
  // An empty chat shows the composer in the middle of the page, between the
  // greeting and the examples; it docks at the bottom once messages exist. The
  // page keeps this one element mounted, so a half-typed question survives.
  // 빈 채팅에선 입력창이 인사말과 예시 사이 화면 가운데에, 메시지가 생기면 아래에
  // 붙는다. 페이지가 같은 요소를 계속 마운트해 두므로 쓰던 질문이 지워지지 않는다.
  centered?: boolean;
}) {
  const [value, setValue] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!prefill) return;
    setValue(prefill.text);
    textareaRef.current?.focus();
  }, [prefill]);

  // Voice input (ADR-046): the heard text joins whatever is already typed, and the
  // cursor goes to its end. Nothing is sent by itself.
  // 음성 입력 (ADR-046): 들은 글은 이미 쓴 글 뒤에 붙고 커서는 끝으로 간다. 저절로 보내지 않는다.
  const voice = useVoiceInput((heard) => {
    setValue((current) => (current.trim() ? `${current.trimEnd()} ${heard}` : heard));
    requestAnimationFrame(() => {
      const box = textareaRef.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
  });
  const listening = voice.phase === "recording" || voice.phase === "starting";
  const voiceBusy = voice.phase !== "idle";

  function handleSend() {
    const text = value.trim();
    if (!text || busy || attaching || voiceBusy) return;
    onSend(text);
    setValue("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  }

  return (
    <div
      data-tutorial="ask"
      className={cn(
        "flex flex-col gap-2",
        centered
          ? // 45rem minus the px-6 padding = 42rem, the example list width (max-w-2xl).
            // 45rem에서 px-6 여백을 빼면 42rem — 예시 목록 너비(max-w-2xl)와 같다.
            "mx-auto w-full max-w-[45rem] px-4 sm:px-6"
          : // No divider strip: the input floats as a card (운하 2026-12-15).
            // 구분 띠 없이 입력창이 떠 있는 카드 (운하 2026-12-15).
            "px-3 pt-1 pb-3 sm:px-4 sm:pb-4",
      )}
    >
      {/* Same centred 1024px column as the messages (운하 2026-12-13).
          메시지와 같은 가운데 1024px 기둥 (운하 2026-12-13). */}
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-2">
      {attaching && (
        <p role="status" className="flex items-center gap-1.5 text-caption text-taupe">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          첨부 준비 중… 사진은 글자를 읽느라 몇 초 걸립니다.
        </p>
      )}
      {voice.phase === "transcribing" && (
        <p role="status" className="flex items-center gap-1.5 text-caption text-taupe">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          받아 적는 중…
        </p>
      )}
      {voice.error && voice.phase === "idle" && (
        <p role="alert" className="flex items-center gap-1.5 text-caption text-semantic-error">
          {voice.error}
          <button
            type="button"
            aria-label="알림 닫기"
            onClick={voice.clearError}
            className="text-taupe hover:text-ink"
          >
            <X className="size-3" />
          </button>
        </p>
      )}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {attachments.map((attachment) => (
            <span
              key={attachment.id}
              className={cn(
                "flex items-center gap-1.5 rounded-md border border-hairline bg-surface px-2 py-1 text-caption text-mocha",
                attachment.parseStatus === "failed" && "border-semantic-error text-semantic-error",
              )}
            >
              {attachment.name}
              <button
                type="button"
                aria-label={`${attachment.name} 제거`}
                onClick={() => onRemoveAttachment(attachment.id)}
                className="text-taupe hover:text-ink"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div
        data-composer-card=""
        className="flex items-end gap-2 rounded-[18px] border border-hairline bg-canvas p-3 shadow-[0_6px_24px_-8px_rgba(66,42,30,0.18)]"
      >
        {canAttach && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={picturesOnly ? ACCEPT_PICTURES : ACCEPT}
              className="hidden"
              onChange={(event) => {
                if (event.target.files && event.target.files.length > 0) {
                  onAttach(event.target.files);
                }
                event.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={picturesOnly ? "사진 첨부" : "파일 첨부"}
              onClick={() => fileInputRef.current?.click()}
              className={COMPOSER_ICON_BUTTON}
            >
              {picturesOnly ? <ImagePlus className="size-4" /> : <Paperclip className="size-4" />}
            </Button>
          </>
        )}
        {listening && (
          <RecordingBar
            elapsed={voice.elapsed}
            maxSeconds={voice.maxSeconds}
            langLabel={VOICE_LANG_LABEL[voice.lang]}
            onCancel={voice.cancel}
          />
        )}
        {/* Hidden, not removed, while recording: what was typed stays.
            녹음 중에는 떼지 않고 숨기기만 한다: 쓰던 글이 남는다. */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder="질문을 입력하세요"
          // 16px on phones: iPhone Safari zooms in on any smaller input and stays zoomed.
          // 휴대폰은 16px: 아이폰 Safari는 그보다 작은 입력칸을 누르면 확대하고 그대로 둔다.
          className={cn(
            "max-h-40 flex-1 resize-none bg-transparent text-base text-ink outline-none placeholder:text-taupe sm:text-body",
            listening && "hidden",
          )}
        />
        {voice.available && (
          <VoiceButton phase={voice.phase} onStart={() => void voice.start()} onStop={() => void voice.stop()} />
        )}
        <Button
          type="button"
          size="icon"
          aria-label="전송"
          disabled={busy || attaching || voiceBusy || !value.trim()}
          onClick={handleSend}
          className={COMPOSER_ICON_BUTTON}
        >
          <Send className="size-4" />
        </Button>
      </div>
      <ComposerFooter remaining={remaining} voice={voice} />
      {busy && (
        <p className="text-micro text-taupe">
          앞 질문에 답하는 중이에요. 새 채팅이나 다른 대화는 바로 쓸 수 있어요.
        </p>
      )}
      </div>
    </div>
  );
}

// A quiet line under the input: personal memory on the left (opens 내 정보),
// today's questions on the right (운하 2026-12-13: count only, no limit number).
// 입력창 아래 조용한 한 줄: 왼쪽 개인 메모리(내 정보로), 오른쪽 오늘 질문 수
// (운하 2026-12-13: 남은 수만, 한도 숫자 없음).
// With voice input on, the spoken-language menu sits beside it on the left (운하 2027-01-02).
// 음성 입력이 켜지면 왼쪽 메모리 옆에 음성 언어 메뉴가 붙는다 (운하 2027-01-02).
function ComposerFooter({ remaining, voice }: { remaining: number | null | undefined; voice: VoiceInput }) {
  const memory = useMemoryEnabled();
  return (
    <div className="flex min-h-4 items-center justify-between gap-3 text-micro text-taupe">
      <span className="flex items-center gap-3">
      {memory === null ? null : (
        <Link
          href="/me"
          className="inline-flex items-center gap-1.5 rounded-sm hover:text-ink focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span
            aria-hidden
            className={cn("size-1.5 rounded-full", memory ? "bg-semantic-success" : "bg-hairline-strong")}
          />
          {memory ? "개인 메모리 켜짐" : "개인 메모리 꺼짐"}
        </Link>
      )}
      {voice.available && (
        <VoiceLangMenu lang={voice.lang} onChange={voice.setLang} disabled={voice.phase !== "idle"} />
      )}
      </span>
      {remaining === undefined ? null : remaining === null ? (
        <span>질문 제한 없음</span>
      ) : (
        <span>
          <span>오늘 남은 질문 {remaining}회</span>
          <span className="max-sm:hidden"> · 자정에 다시 채워짐</span>
        </span>
      )}
    </div>
  );
}
