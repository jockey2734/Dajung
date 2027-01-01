"use client";

import { useEffect, useState } from "react";
import type { Weather } from "@/types/weather";

// The api keeps one reading for everyone, so asking again is cheap.
// api가 관측값 하나를 모두에게 쓰므로 다시 물어도 가볍다.
export const REFRESH_MS = 5 * 60 * 1000;
// How often the age of the reading is checked. Timers stop while a computer sleeps, so a
// plain five-minute timer could start counting again only after it wakes.
// 관측값이 얼마나 지났는지 보는 간격. 컴퓨터가 자는 동안에는 타이머가 멈춰서, 5분 타이머
// 하나만 두면 깨어난 뒤에야 다시 세기 시작한다.
export const CHECK_MS = 30 * 1000;

// The latest reading for the top-bar chip, or null: no key on the server, no reading, a
// failed request. The chip is then simply not shown (운하 2027-01-02). It keeps itself up
// to date, also right after coming back to the tab or the phone app.
// 위쪽 막대 칩의 가장 최근 관측값, 없으면 null: 서버에 키가 없거나, 관측값이 없거나,
// 요청이 실패했다. 그때 칩은 그냥 보이지 않는다 (운하 2027-01-02). 저절로 새 값으로
// 바뀌고, 탭이나 휴대폰 앱으로 돌아왔을 때도 바로 바뀐다.
export function useWeather(): Weather | null {
  const [weather, setWeather] = useState<Weather | null>(null);

  useEffect(() => {
    let ignore = false;
    let loading = false;
    let loadedAt = -Infinity;
    const load = async () => {
      loading = true;
      try {
        const res = await fetch("/api/weather");
        if (!res.ok) return;
        const body = (await res.json()) as Weather | null;
        if (ignore) return;
        loadedAt = Date.now();
        setWeather(body);
      } catch {
        // Keep what is shown: a dropped request is not a reason to hide the chip.
        // 보이던 것을 그대로 둔다: 요청 하나가 끊겼다고 칩을 숨기지 않는다.
      } finally {
        loading = false;
      }
    };
    const refresh = (age: number) => {
      if (document.visibilityState === "visible" && !loading && Date.now() - loadedAt >= age) void load();
    };
    const onVisible = () => refresh(CHECK_MS);
    void load();
    const timer = window.setInterval(() => refresh(REFRESH_MS), CHECK_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      ignore = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return weather;
}
