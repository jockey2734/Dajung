import { Clock } from "@/components/shell/clock";
import { WeatherChip } from "@/components/shell/weather-chip";

// The time and the temperature in one box with a thin line between, like the clock and the
// status icons on an old taskbar (운하 2027-01-02). One 32px box holds both, so their
// text sits on the same line. Phones have no clock and no box, only the temperature.
// 시각과 기온을 한 칸에 두고 가는 선으로 나눈다. 옛 작업 표시줄의 시계와 상태 아이콘처럼
// (운하 2027-01-02). 32px 칸 하나가 둘을 담아 글자가 같은 줄에 놓인다. 휴대폰에는 시각과
// 칸이 없고 기온만 있다.
export function StatusBox() {
  return (
    <div
      data-status-box=""
      className="flex h-8 items-center md:rounded-lg md:border md:border-hairline md:bg-surface-soft"
    >
      <Clock />
      <WeatherChip />
    </div>
  );
}
