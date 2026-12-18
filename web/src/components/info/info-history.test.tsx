import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { InfoHistory } from "./info-history";
import type { InfoVersionOut, InfoVersionSummary } from "@/types/info";

afterEach(() => {
  cleanup();
});

const summary = (seq: number): InfoVersionSummary => ({
  version_id: `v${seq}`,
  seq,
  saved_at: "2026-12-18T01:00:00Z",
  saved_by_name: "테스트",
  titles: ["회비"],
  restored_from: null,
});

const version = (seq: number, sections: [string, string][]): InfoVersionOut => ({
  ...summary(seq),
  sections: sections.map(([title, body]) => ({ title, body, changed_on: null })),
});

const VERSIONS: Record<string, InfoVersionOut> = {
  v2: version(2, [
    ["회비", "학기 회비\n새 금액"],
    ["새 칸", "처음 쓴 줄"],
  ]),
  v1: version(1, [
    ["회비", "학기 회비\n옛 금액"],
    ["옛 칸", "지운 줄"],
  ]),
};

function setup() {
  const getVersion = vi.fn(async (id: string) => VERSIONS[id]);
  render(
    <InfoHistory
      canRestore={false}
      listVersions={async () => [summary(2), summary(1)]}
      getVersion={getVersion}
      onRestore={vi.fn()}
    />,
  );
  return { getVersion, user: userEvent.setup() };
}

// 판 비교 on the 정보 history (운하 brief, 2026-12-18).
// 정보 기록의 판 비교 (운하 브리프, 2026-12-18).
describe("InfoHistory compare", () => {
  it("opens a version on 바뀐 점 against the one before it, section by section", async () => {
    const { getVersion, user } = setup();
    await user.click(screen.getByRole("button", { name: "수정 기록 보기" }));
    await user.click(screen.getByRole("button", { name: "판 2 보기" }));
    expect(getVersion).toHaveBeenCalledWith("v1");

    const panel = screen.getByRole("region", { name: "판 2 내용" });
    expect(within(panel).getByRole("tab", { name: "바뀐 점" })).toHaveAttribute("aria-selected", "true");
    expect(within(panel).getByText("앞 판(#1)과 비교")).toBeInTheDocument();
    expect(panel.querySelector('[data-section-change="added"]')).toHaveTextContent("새 칸");
    expect(panel.querySelector('[data-section-change="removed"]')).toHaveTextContent("지운 칸");
    expect(panel.querySelector('[data-diff="add"]')).toHaveTextContent("추가: 새 금액");
    expect(panel.querySelector('[data-diff="del"]')).toHaveTextContent("삭제: 옛 금액");
  });

  it("still shows the plain content on the 내용 tab", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "수정 기록 보기" }));
    await user.click(screen.getByRole("button", { name: "판 2 보기" }));
    await user.click(screen.getByRole("tab", { name: "내용" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("처음 쓴 줄");
    expect(screen.getByRole("tabpanel").querySelector("[data-diff]")).toBeNull();
  });

  it("says the oldest version has nothing to compare with", async () => {
    const { getVersion, user } = setup();
    await user.click(screen.getByRole("button", { name: "수정 기록 보기" }));
    await user.click(screen.getByRole("button", { name: "판 1 보기" }));
    expect(getVersion).toHaveBeenCalledTimes(1);
    expect(screen.getByText("첫 판이라 비교할 앞 판이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("shows a section renamed without other changes as a rename", async () => {
    VERSIONS.v4 = version(4, [["추가 정보", "같은 글"]]);
    VERSIONS.v3 = version(3, [["회비", "같은 글"]]);
    const getVersion = vi.fn(async (id: string) => VERSIONS[id]);
    render(
      <InfoHistory
        canRestore={false}
        listVersions={async () => [summary(4), summary(3)]}
        getVersion={getVersion}
        onRestore={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "수정 기록 보기" }));
    await user.click(screen.getByRole("button", { name: "판 4 보기" }));
    const change = document.querySelector('[data-section-change="renamed"]') as HTMLElement;
    expect(change).toHaveTextContent("이름 바뀜");
    expect(change).toHaveTextContent("‘회비’에서 이름이 바뀌었습니다. 내용은 같습니다.");
    expect(change.querySelector("[data-diff]")).toBeNull();
  });
});
