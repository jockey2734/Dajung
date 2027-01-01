// GET /api/weather (api/app/schemas/weather.py). The body is null when there is no reading.
// GET /api/weather (api/app/schemas/weather.py). 관측값이 없으면 본문은 null이다.

export type Precipitation = "none" | "rain" | "sleet" | "snow";

export interface Weather {
  place: string;
  // Shown with the numbers: the data's licence asks for its source.
  // 숫자와 함께 보인다: 자료의 이용 조건이 출처 표기다.
  source: string;
  // The hour of the reading with the KST offset, e.g. "2027-01-02T06:00:00+09:00".
  // 관측 시각(정시), KST 오프셋 포함. 예: "2027-01-02T06:00:00+09:00".
  observed_at: string;
  temperature: number;
  humidity: number | null;
  wind: number | null;
  precipitation: Precipitation | null;
}
