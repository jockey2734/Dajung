import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RoutePill } from "./route-pill";

afterEach(() => {
  cleanup();
});

describe("RoutePill", () => {
  // 운하 2027-01-02: web search and chat are routes of their own.
  // 운하 2027-01-02: 웹 검색과 대화는 따로 있는 라우트다.
  it("names the web and chat routes", () => {
    render(
      <>
        <RoutePill route="web_query" />
        <RoutePill route="chat" />
      </>,
    );
    expect(screen.getByText("웹 검색")).toBeInTheDocument();
    expect(screen.getByText("대화")).toBeInTheDocument();
  });

  it("still names answers saved under the old web and plain names", () => {
    render(
      <>
        <RoutePill route="web" />
        <RoutePill route="plain" />
      </>,
    );
    expect(screen.getByText("웹 검색")).toBeInTheDocument();
    expect(screen.getByText("일반 답변")).toBeInTheDocument();
  });

  it("names the search routes and falls back for a name it does not know", () => {
    render(
      <>
        <RoutePill route="knowledge_query" />
        <RoutePill route="handover_query" />
        <RoutePill route="something_new" />
      </>,
    );
    expect(screen.getByText("지식")).toBeInTheDocument();
    expect(screen.getByText("인수인계")).toBeInTheDocument();
    expect(screen.getByText("되묻기")).toBeInTheDocument();
  });
});
