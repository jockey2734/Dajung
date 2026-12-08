import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PaidBadge } from "./paid-badge";

afterEach(() => {
  cleanup();
});

describe("PaidBadge (ADR-033)", () => {
  it("shows when the paid window ends, in KST", () => {
    render(<PaidBadge paidUntil="2026-12-08T06:42:00+00:00" />);
    expect(screen.getByText("유료 모델(Claude) · 15:42까지")).toBeInTheDocument();
  });

  it("uses a 24-hour clock past midnight KST", () => {
    render(<PaidBadge paidUntil="2026-12-08T15:05:00Z" />);
    expect(screen.getByText("유료 모델(Claude) · 00:05까지")).toBeInTheDocument();
  });

  it("renders nothing without a time or with an unreadable one", () => {
    const { container } = render(
      <>
        <PaidBadge />
        <PaidBadge paidUntil="not-a-date" />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
