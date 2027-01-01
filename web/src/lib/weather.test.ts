import { describe, expect, it } from "vitest";

import { observedTime, temperatureText, weatherDetails, weatherIconKey } from "@/lib/weather";
import type { Weather } from "@/types/weather";

const READING: Weather = {
  place: "성균관대 명륜",
  source: "기상청 초단기실황",
  observed_at: "2027-01-02T06:00:00+09:00",
  temperature: -9.8,
  humidity: 60,
  wind: 1,
  precipitation: "none",
};

describe("weather chip wording", () => {
  it("shows the temperature with one decimal and the hour of the reading", () => {
    expect(temperatureText(-9.8)).toBe("-9.8°");
    expect(temperatureText(3)).toBe("3.0°");
    expect(observedTime(READING.observed_at)).toBe("06:00");
  });

  it("lists humidity, wind and precipitation, with a dash for a missing value", () => {
    expect(weatherDetails(READING)).toEqual([
      { label: "습도", value: "60%" },
      { label: "바람", value: "1 m/s" },
      { label: "비·눈", value: "없음" },
    ]);
    expect(
      weatherDetails({ ...READING, humidity: null, wind: null, precipitation: null }).map((d) => d.value),
    ).toEqual(["–", "–", "–"]);
    expect(weatherDetails({ ...READING, precipitation: "sleet" })[2].value).toBe("비와 눈");
  });
});

describe("weather chip icon", () => {
  it("shows rain or snow when it is falling", () => {
    expect(weatherIconKey({ temperature: 17.6, precipitation: "rain" })).toBe("rain");
    expect(weatherIconKey({ temperature: 1.2, precipitation: "sleet" })).toBe("snow");
    expect(weatherIconKey({ temperature: -1.3, precipitation: "snow" })).toBe("snow");
  });

  it("follows the temperature otherwise, and never claims a sky state", () => {
    expect(weatherIconKey({ temperature: -9.8, precipitation: "none" })).toBe("cold");
    expect(weatherIconKey({ temperature: 0, precipitation: null })).toBe("cold");
    expect(weatherIconKey({ temperature: 11.4, precipitation: "none" })).toBe("mild");
    expect(weatherIconKey({ temperature: 31, precipitation: "none" })).toBe("hot");
  });
});
