"use client";

import { useEffect, useState } from "react";

const FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

// "08:26:31" → ["08:26", ":31"]: the seconds are quieter than the time people read.
// "08:26:31" → ["08:26", ":31"]: 초는 사람이 읽는 시각보다 옅게 보인다.
const split = (text: string): [string, string] => [text.slice(0, 5), text.slice(5)];

// The time in Korea, to the second, left of the temperature in the status box (운하 2027-01-02). Its own
// component, so the tick redraws nothing else.
// 상태 칸에서 기온 왼쪽의 한국 시각, 초까지 (운하 2027-01-02). 따로 둔 컴포넌트라 초가 바뀌어도
// 다른 것은 다시 그리지 않는다.
// From md up: on a phone it pushed the buttons off the screen (measured 2027-01-02), and
// the phone shows the time itself.
// md부터 보인다: 휴대폰에서는 버튼을 화면 밖으로 밀어냈고 (2027-01-02에 잼), 시각은
// 휴대폰이 이미 보여 준다.
export function Clock() {
  // Empty until mounted: the server's second is never the browser's.
  // 마운트 전에는 비워 둔다: 서버의 초와 브라우저의 초는 다르다.
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let timer: number;
    const tick = () => {
      const at = new Date();
      setNow(at);
      // Aim at the next full second, so none is skipped as small delays add up.
      // 다음 정각 초에 맞춘다. 작은 지연이 쌓여 초를 건너뛰지 않게 한다.
      timer = window.setTimeout(tick, 1000 - at.getMilliseconds());
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);

  // Unseen zeros hold the exact width until then, so the bar does not move.
  // 그때까지 보이지 않는 0이 같은 너비를 잡아 둔다. 그래서 윗줄이 밀리지 않는다.
  const [time, seconds] = split(now ? FORMAT.format(now) : "00:00:00");

  return (
    <time
      title="지금 시각"
      className="hidden h-full items-center pr-2 pl-2.5 text-body-sm-medium whitespace-nowrap text-ink tabular-nums md:flex"
    >
      <span className={now ? undefined : "invisible"}>
        {time}
        <span className="text-mocha">{seconds}</span>
      </span>
    </time>
  );
}
