import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { NotePreview } from "@/components/notes/note-preview";

afterEach(cleanup);

describe("NotePreview GFM tables", () => {
  it("renders a markdown table in the note preview", () => {
    render(
      <NotePreview
        label="테스트 노트"
        body={"| 항목 | 값 |\n| --- | --- |\n| 항목1 | 10 |"}
      />,
    );

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "항목" })).toBeInTheDocument();
    expect(screen.getByText("항목1")).toBeInTheDocument();
  });
});
