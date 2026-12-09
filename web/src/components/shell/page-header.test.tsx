import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Coffee } from "lucide-react";
import { PageHeader } from "./page-header";

afterEach(() => {
  cleanup();
});

describe("PageHeader", () => {
  it("renders the page title as the h1 with its description and action", () => {
    render(
      <PageHeader icon={Coffee} title="다정 찻장" action={<button type="button">추가</button>}>
        <p>동아리방 차·다구 재고</p>
      </PageHeader>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "다정 찻장" })).toBeInTheDocument();
    expect(screen.getByText("동아리방 차·다구 재고")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "추가" })).toBeInTheDocument();
  });

  it("paints in the page colour family", () => {
    render(<PageHeader icon={Coffee} title="다정 찻장" />);
    expect(screen.getByRole("banner").className).toContain("bg-primary-soft");
  });
});
