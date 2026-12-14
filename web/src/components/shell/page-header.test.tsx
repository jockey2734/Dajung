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

// Slim one-row band on phones on every page (운하 2026-12-15): the description is
// hidden below sm unless it is status, and an optional count sits by the title.
// 모든 페이지의 휴대폰 얇은 한 줄 띠 (운하 2026-12-15): 설명은 상태가 아니면 sm 아래에서
// 숨기고, 제목 옆에 선택 개수.
describe("PageHeader phone band (2026-12-15)", () => {
  it("hides the description on phones and shows the count instead", () => {
    render(
      <PageHeader icon={Coffee} title="자료 목록" count={236}>
        <p>236개 자료 · 설명</p>
      </PageHeader>,
    );
    expect(screen.getByText("236개 자료 · 설명").parentElement).toHaveClass("hidden", "sm:flex");
    expect(document.querySelector("[data-header-count]")).toHaveTextContent("236");
    expect(document.querySelector("[data-header-count]")).toHaveClass("sm:hidden");
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("자료 목록");
  });

  it("keeps status lines when asked", () => {
    render(
      <PageHeader icon={Coffee} title="노트" keepDetails>
        <p>마지막 저장</p>
      </PageHeader>,
    );
    expect(screen.getByText("마지막 저장").parentElement).not.toHaveClass("hidden");
    expect(document.querySelector("[data-header-count]")).toBeNull();
  });
});
