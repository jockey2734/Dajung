"use client";

import { useEffect, useState } from "react";
import { CoffeeAlertOut } from "@/types/pantry";
import { Coffee, X } from "lucide-react";

export function CoffeeAlertBanner({ alert }: { alert: CoffeeAlertOut | null }) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Spec: dismissal = sessionStorage
    if (typeof window !== "undefined") {
      const isDismissed = sessionStorage.getItem("dajung.pantry.alert.dismissed");
      if (isDismissed === "true") {
        setDismissed(true);
      }
    }
  }, []);

  const handleDismiss = () => {
    sessionStorage.setItem("dajung.pantry.alert.dismissed", "true");
    setDismissed(true);
  };

  if (!alert || !alert.alert || dismissed) {
    return null;
  }

  return (
    // Espresso band with cream text: the tokens swap in dark mode, so it stays readable
    // (운하 brief, 2026-12-16).
    // 크림 글자의 에스프레소 띠: 다크 모드에서 토큰이 바뀌어 그대로 읽힌다 (운하 브리프,
    // 2026-12-16).
    <div className="flex items-center justify-between bg-espresso text-cream px-4 py-3 rounded-md mb-6 shadow-sm">
      <div className="flex items-center gap-2">
        <Coffee aria-hidden className="size-4 shrink-0" />
        <span className="font-medium text-sm">
          커피 원두 잔량 {alert.total_estimated_g}g — 보충이 필요합니다
        </span>
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        className="p-1 hover:bg-white/10 dark:hover:bg-on-primary/10 rounded-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream"
        aria-label="닫기"
      >
        <X aria-hidden className="w-4 h-4" />
      </button>
    </div>
  );
}
