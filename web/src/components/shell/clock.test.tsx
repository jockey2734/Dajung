import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

import { Clock } from "@/components/shell/clock";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("shows Korean time and moves on every second", () => {
  vi.setSystemTime(new Date("2027-01-02T14:59:58.400Z"));
  render(<Clock />);
  expect(screen.getByTitle("지금 시각")).toHaveTextContent("23:59:58");
  act(() => void vi.advanceTimersByTime(600));
  expect(screen.getByTitle("지금 시각")).toHaveTextContent("23:59:59");
  act(() => void vi.advanceTimersByTime(1000));
  expect(screen.getByTitle("지금 시각")).toHaveTextContent("00:00:00");
});
