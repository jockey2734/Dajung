import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DocumentUploadDialog } from "./document-upload-dialog";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/admin/docs/folders") return Response.json(["세미나", "사건사고"]);
    if (url === "/api/admin/docs" && init?.method === "POST") {
      return Response.json({ folder: "세미나", filename: "가이드.pdf", status: "processing" }, { status: 202 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const posts = () =>
  fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");

async function pickFile(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "자료 올리기" }));
  await user.selectOptions(await screen.findByLabelText("폴더"), "세미나");
  await user.upload(
    screen.getByLabelText("파일"),
    new File(["x"], "가이드.pdf", { type: "application/pdf" }),
  );
  await user.click(screen.getByRole("button", { name: "다음" }));
}

// Staff upload with a 수락/거절 confirm and no delete (ADR-034, 2026-12-10).
// 집행부 업로드: 수락/거절 확인, 삭제 없음 (ADR-034, 2026-12-10).
describe("DocumentUploadDialog", () => {
  it("asks 파일을 업로드하시겠습니까? and sends only after 수락", async () => {
    const user = userEvent.setup();
    const onUploaded = vi.fn();
    render(<DocumentUploadDialog canDelete={false} onUploaded={onUploaded} />);

    await pickFile(user);
    expect(screen.getByText("파일을 업로드하시겠습니까?")).toBeInTheDocument();
    expect(screen.getByText(/직접 지울 수 없습니다/)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "수락" }));

    expect(posts()).toHaveLength(1);
    expect(onUploaded).toHaveBeenCalledWith(expect.objectContaining({ filename: "가이드.pdf" }));
    expect(await screen.findByText("올렸습니다")).toBeInTheDocument();
  });

  it("sends nothing on 거절", async () => {
    const user = userEvent.setup();
    render(<DocumentUploadDialog canDelete={false} />);

    await pickFile(user);
    await user.click(screen.getByRole("button", { name: "거절" }));

    expect(posts()).toHaveLength(0);
    expect(screen.queryByText("파일을 업로드하시겠습니까?")).not.toBeInTheDocument();
  });

  it("never offers 사건사고 and tells admins they can delete", async () => {
    const user = userEvent.setup();
    render(<DocumentUploadDialog canDelete />);

    await user.click(screen.getByRole("button", { name: "자료 올리기" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toContain("세미나");
    expect(options).not.toContain("사건사고");

    await user.selectOptions(screen.getByLabelText("폴더"), "세미나");
    await user.upload(screen.getByLabelText("파일"), new File(["x"], "a.md"));
    await user.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByText(/관리자 → 문서에서 지울 수 있습니다/)).toBeInTheDocument();
  });
});
