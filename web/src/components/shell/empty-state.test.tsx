import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { EmptyState } from "@/components/shell/empty-state";

afterEach(() => {
  cleanup();
});

describe("EmptyState", () => {
  it("shows the mascot, the title and the hint as one status", () => {
    render(<EmptyState title="아직 자료가 없어요" hint="운영진이 자료를 올리면 여기에 보여요." />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("아직 자료가 없어요");
    expect(status).toHaveTextContent("운영진이 자료를 올리면 여기에 보여요.");
    expect(status.querySelector("img")?.getAttribute("src")).toContain("mascot-512.png");
  });

  it("uses a smaller mascot in narrow spots", () => {
    render(<EmptyState title="대화가 없어요" size="sm" />);
    expect(screen.getByRole("status").querySelector("img")).toHaveAttribute("width", "56");
  });
});
