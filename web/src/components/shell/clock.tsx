"use client";

import { useEffect, useState } from "react";

const FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

// The time in Korea, to the second, after the weather chip (운하 2027-01-02). Its own
// component, so the tick redraws nothing else.
// 날씨 칩 다음의 한국 시각, 초까지 (운하 2027-01-02). 따로 둔 컴포넌트라 초가 바뀌어도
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

  return (
    <time
      title="지금 시각"
      className="hidden min-w-[8ch] text-center text-body-sm-medium whitespace-nowrap text-mocha tabular-nums md:inline-block"
    >
      {now && FORMAT.format(now)}
    </time>
  );
}
