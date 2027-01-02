"use client";

import {
  CloudRain,
  CloudSnow,
  Thermometer,
  ThermometerSnowflake,
  ThermometerSun,
  type LucideIcon,
} from "lucide-react";
import { Popover } from "radix-ui";

import { useWeather } from "@/lib/use-weather";
import {
  observedTime,
  temperatureText,
  weatherDetails,
  weatherIconKey,
  type WeatherIconKey,
} from "@/lib/weather";

// The weather chip, right half of the status box (운하 2027-01-02): an icon and the
// temperature; the thin line on its left is there only when it follows the clock.
// Pressing it opens a small card with humidity, wind, rain or snow, and the source — the
// data is 공공누리 type 1, so 기상청 is named wherever the numbers are.
// 날씨 칩, 상태 칸의 오른쪽 반 (운하 2027-01-02): 아이콘과 기온. 왼쪽의 가는 선은 시각
// 다음에 올 때만 있다. 누르면 습도·바람·비나 눈과 출처가 든 작은 카드가 열린다 —
// 자료가 공공누리 1유형이라 숫자가 있는 곳마다 기상청을 밝힌다.
const ICONS: Record<WeatherIconKey, LucideIcon> = {
  rain: CloudRain,
  snow: CloudSnow,
  cold: ThermometerSnowflake,
  hot: ThermometerSun,
  mild: Thermometer,
};

export function WeatherChip() {
  const weather = useWeather();
  if (weather === null) return null;

  const Icon = ICONS[weatherIconKey(weather)];
  const temperature = temperatureText(weather.temperature);

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={`지금 날씨 ${temperature}`}
          title="지금 날씨"
          className="relative inline-flex h-full items-center gap-1.5 rounded-lg px-2 text-body-sm-medium text-ink tabular-nums transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[state=open]:bg-muted md:rounded-l-none md:rounded-r-[7px] md:pr-2.5 md:before:absolute md:before:left-0 md:before:h-3.5 md:before:w-px md:before:bg-hairline-strong"
        >
          <Icon aria-hidden="true" className="size-4 text-primary" />
          {temperature}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-60 rounded-xl border border-hairline-strong bg-canvas p-4 text-ink shadow-lg outline-none"
        >
          <div className="flex items-center justify-between text-caption text-taupe">
            <span>{weather.place}</span>
            <span>{observedTime(weather.observed_at)} 관측</span>
          </div>
          <div className="mt-2 flex items-center gap-2.5">
            <Icon aria-hidden="true" strokeWidth={1.7} className="size-7 text-primary" />
            <span className="text-[28px] leading-none font-semibold tabular-nums">
              {temperature}
            </span>
          </div>
          <dl className="mt-3 grid grid-cols-3 border-t border-hairline pt-2.5">
            {weatherDetails(weather).map(({ label, value }) => (
              <div key={label}>
                <dt className="text-[11.5px] text-taupe">{label}</dt>
                <dd className="text-body-sm-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2.5 text-[11px] text-taupe">{weather.source}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
