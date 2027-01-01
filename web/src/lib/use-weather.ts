"use client";

import { useEffect, useState } from "react";
import type { Weather } from "@/types/weather";

// The api keeps one reading for everyone, so asking again is cheap; ten minutes keeps a
// tab that stays open all day close to the hourly reading.
// api가 관측값 하나를 모두에게 쓰므로 다시 물어도 가볍다. 하루 종일 열어 둔 탭도 10분마다
// 물어 매시 관측값을 따라간다.
const REFRESH_MS = 10 * 60 * 1000;

// The latest reading for the top-bar chip, or null: no key on the server, no reading, a
// failed request. The chip is then simply not shown (운하 2027-01-02).
// 위쪽 막대 칩의 가장 최근 관측값, 없으면 null: 서버에 키가 없거나, 관측값이 없거나,
// 요청이 실패했다. 그때 칩은 그냥 보이지 않는다 (운하 2027-01-02).
export function useWeather(): Weather | null {
  const [weather, setWeather] = useState<Weather | null>(null);

  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        const res = await fetch("/api/weather");
        if (!res.ok) return;
        const body = (await res.json()) as Weather | null;
        if (!ignore) setWeather(body);
      } catch {
        // Keep what is shown: a dropped request is not a reason to hide the chip.
        // 보이던 것을 그대로 둔다: 요청 하나가 끊겼다고 칩을 숨기지 않는다.
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      ignore = true;
      window.clearInterval(timer);
    };
  }, []);

  return weather;
}
