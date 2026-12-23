import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { InfoHistory } from "@/components/info/info-history";
import type { InfoVersionOut, InfoVersionSummary } from "@/types/info";

afterEach(cleanup);

const summary = (seq: number): InfoVersionSummary => ({
  version_id: `v${seq}`,
  seq,
  saved_at: "2026-12-21T01:00:00Z",
  saved_by_name: "테스트",
  titles: ["회비"],
  restored_from: null,
});

const tableBody = "| 항목 | 값 |\n| --- | --- |\n| 항목1 | 10 |";

const versions: Record<string, InfoVersionOut> = {
  v2: {
    ...summary(2),
    sections: [{ title: "회비", body: tableBody, changed_on: null }],
  },
  v1: {
    ...summary(1),
    sections: [{ title: "회비", body: "예전 글", changed_on: null }],
  },
};

describe("InfoHistory GFM tables", () => {
  it("renders a markdown table in a version's content", async () => {
    const user = userEvent.setup();
    render(
      <InfoHistory
        canRestore={false}
        listVersions={async () => [summary(2), summary(1)]}
        getVersion={async (id: string) => versions[id]}
        onRestore={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "수정 기록 보기" }));
    await user.click(screen.getByRole("button", { name: "판 2 보기" }));
    await user.click(screen.getByRole("tab", { name: "내용" }));

    const panel = screen.getByRole("region", { name: "판 2 내용" });
    expect(within(panel).getByRole("table")).toBeInTheDocument();
    expect(within(panel).getByRole("columnheader", { name: "값" })).toBeInTheDocument();
  });
});
