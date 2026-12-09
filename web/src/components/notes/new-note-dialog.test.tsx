import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { NewNoteDialog } = await import("@/components/notes/new-note-dialog");

const fetchMock = vi.fn();

beforeEach(() => vi.stubGlobal("fetch", fetchMock));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  push.mockReset();
});

describe("NewNoteDialog", () => {
  it("creates a note in the chosen folder and opens its editor", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/notes/folders") return Response.json(["rules", "tea"]);
      if (url === "/api/notes" && init?.method === "POST") {
        return Response.json({ doc_id: "new1" }, { status: 201 });
      }
      throw new Error(`unexpected ${url}`);
    });
    render(<NewNoteDialog />);
    await user.click(screen.getByRole("button", { name: "새 노트" }));
    await user.selectOptions(await screen.findByLabelText("폴더"), "차");
    await user.type(screen.getByLabelText("노트 이름"), "백차 우리는 법");
    await user.click(screen.getByRole("button", { name: "만들기" }));
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({
      folder: "tea",
      name: "백차 우리는 법",
      body: "# 백차 우리는 법\n",
    });
    expect(push).toHaveBeenCalledWith("/files/notes/new1");
  });

  it("shows the server's message for a duplicate name", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/notes/folders") return Response.json(["tea"]);
      return Response.json(
        { error: { code: "note_exists", message: "같은 이름의 노트가 이미 있습니다." } },
        { status: 409 },
      );
    });
    render(<NewNoteDialog />);
    await user.click(screen.getByRole("button", { name: "새 노트" }));
    await user.type(await screen.findByLabelText("노트 이름"), "녹차");
    await user.click(screen.getByRole("button", { name: "만들기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("같은 이름의 노트가 이미 있습니다.");
    expect(push).not.toHaveBeenCalled();
  });
});
