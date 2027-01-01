import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RoleProvider } from "@/lib/role-context";
import { VOICE_LANG_KEY } from "@/lib/use-voice-input";
import { ChatComposer } from "./chat-composer";

const recorder = vi.hoisted(() => ({
  startRecording: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("@/lib/voice-recorder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/voice-recorder")>();
  return { ...actual, startRecording: recorder.startRecording };
});

const noop = () => {};

type Reply = { status: number; body: unknown };

function mockFetch(status: Reply, transcribe: Reply = { status: 200, body: { text: "다즐링 있어?" } }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const reply = init?.method === "POST" ? transcribe : status;
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
  return calls;
}

const ON: Reply = { status: 200, body: { enabled: true, languages: ["ko", "en"], max_seconds: 60, left_today: 60 } };
const OFF: Reply = { status: 200, body: { enabled: false, languages: [], max_seconds: 60, left_today: null } };

function renderComposer(onSend = noop) {
  return render(
    <RoleProvider role="staff" memoryEnabled={true}>
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={5} onSend={onSend} />
    </RoleProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  recorder.stop.mockResolvedValue(new Blob([new Uint8Array(64)], { type: "audio/wav" }));
  recorder.startRecording.mockResolvedValue({ stop: recorder.stop, cancel: recorder.cancel });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ChatComposer voice input (ADR-046)", () => {
  it("shows no microphone and no language menu while voice input is off", async () => {
    const calls = mockFetch(OFF);
    renderComposer();
    await waitFor(() => expect(calls.length).toBe(1));
    expect(screen.queryByRole("button", { name: "음성으로 입력" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /음성 입력 언어/ })).not.toBeInTheDocument();
  });

  it("shows nothing when the status call fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    renderComposer();
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "음성으로 입력" })).not.toBeInTheDocument();
  });

  it("puts the microphone before 전송 and names the spoken language under the box", async () => {
    mockFetch(ON);
    renderComposer();
    const mic = await screen.findByRole("button", { name: "음성으로 입력" });
    const send = screen.getByRole("button", { name: "전송" });
    expect(mic.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "음성 입력 언어: 한국어" })).toHaveTextContent("음성 한국어");
  });

  it("records, shows the language while listening, and appends the text without sending", async () => {
    const calls = mockFetch(ON);
    const onSend = vi.fn();
    const user = userEvent.setup();
    renderComposer(onSend);
    await user.type(screen.getByPlaceholderText("질문을 입력하세요"), "혹시");
    await user.click(await screen.findByRole("button", { name: "음성으로 입력" }));

    expect(await screen.findByText(/듣는 중… 한국어/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "녹음 끝내기" }));
    await waitFor(() => expect(screen.getByPlaceholderText("질문을 입력하세요")).toHaveValue("혹시 다즐링 있어?"));
    expect(onSend).not.toHaveBeenCalled();

    const post = calls.find((c) => c.init?.method === "POST");
    expect(post?.url).toBe("/api/stt");
    const form = post?.init?.body as FormData;
    expect(form.get("lang")).toBe("ko");
    expect(form.get("audio")).toBeInstanceOf(Blob);
  });

  it("sends the language picked in the menu and remembers it in this browser", async () => {
    const calls = mockFetch(ON);
    const user = userEvent.setup();
    renderComposer();
    await user.click(await screen.findByRole("button", { name: "음성 입력 언어: 한국어" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "English" }));
    expect(window.localStorage.getItem(VOICE_LANG_KEY)).toBe("en");
    expect(screen.getByRole("button", { name: "음성 입력 언어: English" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "음성으로 입력" }));
    expect(await screen.findByText(/듣는 중… English/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "녹음 끝내기" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "POST")).toBe(true));
    const form = calls.find((c) => c.init?.method === "POST")?.init?.body as FormData;
    expect(form.get("lang")).toBe("en");
  });

  it("starts in the language this browser remembered", async () => {
    window.localStorage.setItem(VOICE_LANG_KEY, "en");
    mockFetch(ON);
    renderComposer();
    expect(await screen.findByRole("button", { name: "음성 입력 언어: English" })).toBeInTheDocument();
  });

  it("cancel throws the recording away and brings the typed text back", async () => {
    const calls = mockFetch(ON);
    const user = userEvent.setup();
    renderComposer();
    await user.type(screen.getByPlaceholderText("질문을 입력하세요"), "쓰던 글");
    await user.click(await screen.findByRole("button", { name: "음성으로 입력" }));
    await user.click(await screen.findByRole("button", { name: "취소" }));
    expect(recorder.cancel).toHaveBeenCalled();
    expect(screen.getByPlaceholderText("질문을 입력하세요")).toBeVisible();
    expect(screen.getByPlaceholderText("질문을 입력하세요")).toHaveValue("쓰던 글");
    expect(calls.some((c) => c.init?.method === "POST")).toBe(false);
  });

  it("says what went wrong in the api's words", async () => {
    mockFetch(ON, {
      status: 503,
      body: { error: { code: "stt_unavailable", message: "음성 인식이 지금 응답하지 않습니다. 글로 입력해 주세요." } },
    });
    const user = userEvent.setup();
    renderComposer();
    await user.click(await screen.findByRole("button", { name: "음성으로 입력" }));
    await user.click(await screen.findByRole("button", { name: "녹음 끝내기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("음성 인식이 지금 응답하지 않습니다");
  });

  it("explains a blocked microphone", async () => {
    mockFetch(ON);
    const { RecorderError } = await import("@/lib/voice-recorder");
    recorder.startRecording.mockRejectedValueOnce(new RecorderError("denied", "NotAllowedError"));
    const user = userEvent.setup();
    renderComposer();
    await user.click(await screen.findByRole("button", { name: "음성으로 입력" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("브라우저 설정에서 마이크를 허용해 주세요");
  });

  it("says so when nothing was heard", async () => {
    mockFetch(ON, { status: 200, body: { text: "   " } });
    const user = userEvent.setup();
    renderComposer();
    await user.click(await screen.findByRole("button", { name: "음성으로 입력" }));
    await user.click(await screen.findByRole("button", { name: "녹음 끝내기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("들린 말이 없습니다");
  });
});
