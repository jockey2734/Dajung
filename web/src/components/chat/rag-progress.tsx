"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import { WaitCards } from "@/components/chat/wait-cards";
import { RAG_STAGES, type RagStage } from "@/lib/chat-types";
import { cn } from "@/lib/utils";
import { formatElapsed } from "@/lib/wait-cards";

// webapp-spec S4: dots cycle 1->2->3, 400ms interval, sand->espresso.
// webapp-spec S4: 점 1→2→3 순환, 400ms 간격, sand→espresso.
const DOT_INTERVAL_MS = 400;

const STAGE_NAMES: Record<RagStage, string> = {
  routing: "분류",
  retrieving: "검색",
  generating: "정리",
};

function StageSteps({ stage }: { stage: RagStage }) {
  const current = RAG_STAGES.indexOf(stage);
  return (
    <ol aria-label="진행 단계" className="flex items-center gap-1.5 text-micro">
      {RAG_STAGES.map((step, i) => (
        <li
          key={step}
          aria-current={i === current ? "step" : undefined}
          className={cn(
            i < current && "text-taupe",
            i === current && "font-medium text-espresso",
            i > current && "text-sand",
          )}
        >
          {/* A drawn check, not the ✓ character (icons, not emoji; 운하 2026-12-18).
              ✓ 글자 대신 그린 체크 (이모지 대신 아이콘, 운하 2026-12-18). */}
          {i < current && <Check aria-hidden className="mr-0.5 inline size-3 align-[-0.125em]" />}
          {STAGE_NAMES[step]}
        </li>
      ))}
    </ol>
  );
}

function secondsSince(startMs: number): number {
  return Math.max(0, Math.floor((Date.now() - startMs) / 1000));
}

export function RagProgress({
  label,
  stage = null,
  startedAt,
}: {
  label: string;
  stage?: RagStage | null;
  // When the answer began; after a refresh the timer continues from there.
  // 답을 시작한 시각. 새로고침 뒤에는 타이머가 거기서부터 이어진다.
  startedAt?: string;
}) {
  const [activeDots, setActiveDots] = useState(1);
  const [startMs] = useState(() => {
    const parsed = startedAt ? Date.parse(startedAt) : Number.NaN;
    return Number.isNaN(parsed) ? Date.now() : parsed;
  });
  const [elapsed, setElapsed] = useState(() => secondsSince(startMs));

  useEffect(() => {
    const id = setInterval(() => {
      setActiveDots((n) => (n % 3) + 1);
    }, DOT_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const id = setInterval(() => setElapsed(secondsSince(startMs)), 1000);
    return () => clearInterval(id);
  }, [startMs]);

  return (
    <div className="flex flex-col gap-3 py-2">
      <div className="flex items-center gap-3">
        {/* unoptimized — see top-bar.tsx: no sharp in the standalone image, and
            this fixed-size source needs no transform. */}
        {/* unoptimized — top-bar.tsx 참고: standalone 이미지에 sharp 없고, 고정
            크기 원본이라 변환이 불필요. */}
        {/* Dark: rounded and dimmed like the welcome mascot (chat-empty-state.tsx).
            어둠: 첫 화면 마스코트처럼 둥글고 살짝 어둡게 (chat-empty-state.tsx). */}
        <Image
          src="/icons/mascot-192.png"
          alt="다정 마스코트"
          width={32}
          height={32}
          unoptimized
          className="dark:rounded-lg dark:brightness-[0.86]"
        />
        <div className="flex flex-col gap-1.5">
          {/* Only the label is a live region — a ticking timer would be read out every second. */}
          {/* 라벨만 라이브 영역 — 초마다 바뀌는 타이머까지 넣으면 매초 읽힌다. */}
          <p className="text-body-sm text-taupe" role="status" aria-live="polite">
            {label}
          </p>
          <div className="flex items-center gap-3">
            <div className="flex gap-1">
              {[1, 2, 3].map((dot) => (
                <span
                  key={dot}
                  className={cn(
                    "size-1.5 rounded-full transition-colors duration-200",
                    dot <= activeDots ? "bg-espresso" : "bg-sand",
                  )}
                />
              ))}
            </div>
            {stage && <StageSteps stage={stage} />}
            {elapsed >= 1 && <span className="text-micro tabular-nums text-sand">{formatElapsed(elapsed)}</span>}
          </div>
        </div>
      </div>
      <WaitCards />
    </div>
  );
}
