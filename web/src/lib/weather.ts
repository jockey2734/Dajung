import type { Precipitation, Weather } from "@/types/weather";

// The weather chip in the top bar (운하 2027-01-02): the latest 기상청 reading near the
// campus. Pure helpers, so the wording and the icon choice are tested without a render.
// 위쪽 막대의 날씨 칩 (운하 2027-01-02): 캠퍼스 근처의 가장 최근 기상청 관측값. 순수
// 함수로 두어 문구와 아이콘 고르기를 렌더 없이 테스트한다.

export const PRECIPITATION_LABELS: Record<Precipitation, string> = {
  none: "없음",
  rain: "비",
  sleet: "비와 눈",
  snow: "눈",
};

// "-9.8°": one decimal, as 기상청 reports it.
// "-9.8°": 기상청이 내는 대로 소수 한 자리.
export function temperatureText(temperature: number): string {
  return `${temperature.toFixed(1)}°`;
}

// "06:00" from "2027-01-02T06:00:00+09:00": the api sends the hour with the KST offset.
// "2027-01-02T06:00:00+09:00"에서 "06:00": api는 관측 시각을 KST 오프셋과 함께 보낸다.
export function observedTime(observedAt: string): string {
  return observedAt.slice(11, 16);
}

export type WeatherIconKey = "rain" | "snow" | "cold" | "hot" | "mild";

// The reading has no sky state, so the icon never says sunny or cloudy (운하 2027-01-02):
// rain or snow when it is falling, otherwise a thermometer that follows the temperature.
// 관측값에는 하늘 상태가 없어서 아이콘은 맑음·흐림을 말하지 않는다 (운하 2027-01-02):
// 비나 눈이 오면 그것을, 아니면 기온을 따르는 온도계를 보인다.
const COLD_AT_OR_BELOW = 0;
const HOT_AT_OR_ABOVE = 28;

export function weatherIconKey(weather: Pick<Weather, "temperature" | "precipitation">): WeatherIconKey {
  if (weather.precipitation === "rain") return "rain";
  if (weather.precipitation === "sleet" || weather.precipitation === "snow") return "snow";
  if (weather.temperature <= COLD_AT_OR_BELOW) return "cold";
  if (weather.temperature >= HOT_AT_OR_ABOVE) return "hot";
  return "mild";
}

// The three small readings under the temperature; a value the station did not report
// shows as a dash.
// 기온 아래의 작은 값 셋. 관측소가 내지 않은 값은 줄표로 보인다.
export function weatherDetails(weather: Weather): { label: string; value: string }[] {
  return [
    { label: "습도", value: weather.humidity === null ? "–" : `${weather.humidity}%` },
    { label: "바람", value: weather.wind === null ? "–" : `${weather.wind} m/s` },
    {
      label: "비·눈",
      value: weather.precipitation === null ? "–" : PRECIPITATION_LABELS[weather.precipitation],
    },
  ];
}
