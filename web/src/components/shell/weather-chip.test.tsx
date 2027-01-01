import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { WeatherChip } from "@/components/shell/weather-chip";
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

function answer(body: Weather | null, ok = true) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, json: async () => body });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WeatherChip (운하 2027-01-02)", () => {
  it("shows the temperature, and the card with the source when pressed", async () => {
    const fetchMock = answer(READING);
    const user = userEvent.setup();
    render(<WeatherChip />);

    const chip = await screen.findByRole("button", { name: "지금 날씨 -9.8°" });
    expect(fetchMock).toHaveBeenCalledWith("/api/weather");
    expect(screen.queryByText("기상청 초단기실황")).not.toBeInTheDocument();

    await user.click(chip);
    expect(await screen.findByText("기상청 초단기실황")).toBeInTheDocument();
    expect(screen.getByText("성균관대 명륜")).toBeInTheDocument();
    expect(screen.getByText("06:00 관측")).toBeInTheDocument();
    expect(screen.getByText("60%")).toBeInTheDocument();
    expect(screen.getByText("1 m/s")).toBeInTheDocument();
    expect(screen.getByText("없음")).toBeInTheDocument();
  });

  it("is not shown when there is no reading", async () => {
    const fetchMock = answer(null);
    render(<WeatherChip />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is not shown when the request fails", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    render(<WeatherChip />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    cleanup();
    answer(READING, false);
    render(<WeatherChip />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
