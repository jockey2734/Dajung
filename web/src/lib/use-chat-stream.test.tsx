import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useChatStream } from "./use-chat-stream";

function streamResponse(payload: string): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream" },
  });
}

describe("useChatStream", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("uses server-provided done.remaining instead of local countdown", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ sessions: [] }),
      })
      .mockResolvedValueOnce(
        streamResponse(
          'event: done\ndata: {"latency_ms":40,"model_used":"claude-haiku-4-5","session_id":"s1","remaining":12}\n\n',
        ),
      )
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ sessions: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "s1", title: "t", messages: [] }),
      });

    const { result } = renderHook(() => useChatStream());

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));
    // Unknown until the server says; no fixed guess (2026-12-13).
    // 서버가 알려 주기 전엔 모름 — 고정 추측값 없음 (2026-12-13).
    expect(result.current.remaining).toBeUndefined();

    await act(async () => {
      result.current.sendMessage("질문");
    });

    await waitFor(() => expect(result.current.remaining).toBe(12));
  });

  // After `done`, the turn-local assistant id gets swapped for the DB id via
  // a session-detail refetch — feedback needs that real id.
  // `done` 이후 턴 로컬 assistant id가 세션 상세 재조회로 DB id로 교체된다 —
  // 피드백은 이 실제 id가 필요하다.
  it("swaps turn-local message ids for real ones after done", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce(
        streamResponse(
          'event: session\ndata: {"session_id":"s1"}\n\n' +
            'event: done\ndata: {"latency_ms":40,"model_used":"claude-haiku-4-5","session_id":"s1","remaining":12}\n\n',
        ),
      )
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "real-assistant-id",
              role: "assistant",
              content: "답변",
              metadata: {},
              created_at: "2026-01-01T00:00:00Z",
              my_feedback: null,
            },
          ],
        }),
      });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      result.current.sendMessage("질문");
    });

    await waitFor(() =>
      expect(result.current.messages.some((m) => m.id === "real-assistant-id")).toBe(true),
    );
  });

  it("restores my_feedback when a session is loaded", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "m1",
              role: "assistant",
              content: "답변",
              metadata: {},
              created_at: "2026-01-01T00:00:00Z",
              my_feedback: 1,
            },
          ],
        }),
      });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      await result.current.selectSession("s1");
    });

    expect(result.current.messages[0].myFeedback).toBe(1);
  });

  // PR #55 review (b): pydantic's six fractional digits are re-serialized to the
  // three-digit shape the HTML datetime attribute accepts; garbage becomes undefined.
  // PR #55 리뷰 (b): pydantic의 소수 여섯 자리를 HTML datetime 속성이 받는 세 자리
  // 형태로 재직렬화하고, 해석 불가 값은 undefined가 된다.
  it("normalizes created_at to millisecond ISO and drops unparseable values", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "m1",
              role: "user",
              content: "질문",
              metadata: {},
              created_at: "2026-09-14T11:18:09.123456+00:00",
              my_feedback: null,
            },
            {
              id: "m2",
              role: "assistant",
              content: "답변",
              metadata: {},
              created_at: "not-a-date",
              my_feedback: null,
            },
          ],
        }),
      });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      await result.current.selectSession("s1");
    });

    expect(result.current.messages[0].createdAt).toBe("2026-09-14T11:18:09.123Z");
    expect(result.current.messages[1].createdAt).toBeUndefined();
  });

  // webapp-spec S29: loaded rows carry the DB created_at; a live turn is
  // stamped with the client clock until the post-done refresh replaces it.
  // webapp-spec S29: 로드된 행은 DB created_at을 가지고, 라이브 턴은 done 후
  // 새로고침이 교체하기 전까지 클라이언트 시각이 찍힌다.
  it("maps created_at onto createdAt for loaded rows and stamps live turns with the client clock", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "m1",
              role: "user",
              content: "질문",
              metadata: {},
              created_at: "2026-01-01T00:00:00Z",
              my_feedback: null,
            },
          ],
        }),
      })
      // Non-SSE failure keeps the live turn's client-side rows in place.
      // SSE가 아닌 실패는 라이브 턴의 클라이언트 행을 그대로 남긴다.
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "실패" } }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }),
      );

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      await result.current.selectSession("s1");
    });
    expect(result.current.messages[0].createdAt).toBe("2026-01-01T00:00:00.000Z");

    const before = Date.now();
    await act(async () => {
      result.current.sendMessage("새 질문");
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(3));

    const [, liveUser, liveAssistant] = result.current.messages;
    expect(liveUser.createdAt).toBeDefined();
    expect(liveAssistant.createdAt).toBe(liveUser.createdAt);
    const stamped = new Date(liveUser.createdAt as string).getTime();
    expect(stamped).toBeGreaterThanOrEqual(before);
    expect(stamped).toBeLessThanOrEqual(Date.now());
  });

  it("setFeedback: click sends PUT, re-click sends DELETE, other button replaces via PUT", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "m1",
              role: "assistant",
              content: "답변",
              metadata: {},
              created_at: "2026-01-01T00:00:00Z",
              my_feedback: null,
            },
          ],
        }),
      });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));
    await act(async () => {
      await result.current.selectSession("s1");
    });

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    await act(async () => {
      await result.current.setFeedback("m1", 1);
    });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/messages/m1/feedback", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating: 1 }),
    });
    expect(result.current.messages[0].myFeedback).toBe(1);

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    await act(async () => {
      await result.current.setFeedback("m1", 1);
    });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/messages/m1/feedback", { method: "DELETE" });
    expect(result.current.messages[0].myFeedback).toBe(null);

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    await act(async () => {
      await result.current.setFeedback("m1", -1);
    });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/messages/m1/feedback", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating: -1 }),
    });
    expect(result.current.messages[0].myFeedback).toBe(-1);
  });

  it("setFeedback: rolls back the optimistic update on failure", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "m1",
              role: "assistant",
              content: "답변",
              metadata: {},
              created_at: "2026-01-01T00:00:00Z",
              my_feedback: null,
            },
          ],
        }),
      });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));
    await act(async () => {
      await result.current.selectSession("s1");
    });

    fetchMock.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.setFeedback("m1", 1);
    });

    expect(result.current.messages[0].myFeedback).toBe(null);
  });

  // webapp-spec S27: the offer arrives on done and must survive the internal
  // post-done id swap (refreshMessages) — but only for the live turn, never
  // restored from session metadata.
  // webapp-spec S27: 제안은 done으로 도착하고 done 직후 내부 id 교체
  // (refreshMessages)를 견뎌야 한다 — 단 라이브 턴에서만, 세션 metadata
  // 복원은 없다.
  function offerTurnMocks(fetchMock: ReturnType<typeof vi.fn>) {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce(
        streamResponse(
          'event: session\ndata: {"session_id":"s1"}\n\n' +
            'event: done\ndata: {"latency_ms":40,"model_used":"","session_id":"s1","remaining":12,"offer":"web_search"}\n\n',
        ),
      )
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "real-u1",
              role: "user",
              content: "원래 질문",
              metadata: {},
              created_at: "2026-01-01T00:00:00Z",
              my_feedback: null,
            },
            {
              id: "real-a1",
              role: "assistant",
              content: "문서 검색에 실패했습니다. 웹 검색을 시도해보시겠습니까?",
              metadata: { route: "knowledge_query", offer: "web_search" },
              created_at: "2026-01-01T00:00:01Z",
              my_feedback: null,
            },
          ],
        }),
      });
  }

  it("keeps done.offer and the original question on the turn across the id swap", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    offerTurnMocks(fetchMock);

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      result.current.sendMessage("원래 질문");
    });

    await waitFor(() => {
      const offered = result.current.messages.find((m) => m.id === "real-a1");
      expect(offered?.offer).toBe("web_search");
      expect(offered?.retryQuery).toBe("원래 질문");
    });
    // The rag turn's request body must not carry a mode field.
    // rag 턴의 요청 바디에는 mode 필드가 없어야 한다.
    const [, ragInit] = fetchMock.mock.calls.find(([url]) => url === "/api/chat/stream") as [
      string,
      { body: string },
    ];
    expect(JSON.parse(ragInit.body)).not.toHaveProperty("mode");
  });

  it("acceptOffer resends the original question as a new turn with the picked mode and consumes the offer", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    offerTurnMocks(fetchMock);

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      result.current.sendMessage("원래 질문");
    });
    await waitFor(() =>
      expect(result.current.messages.find((m) => m.id === "real-a1")?.offer).toBe("web_search"),
    );

    // The follow-up turn errors out on purpose: the error path skips the
    // refetch, so the consumed flag stays observable without racing it.
    // 후속 턴은 일부러 에러로 끝낸다: 에러 경로는 재조회를 건너뛰므로 소비
    // 플래그를 경합 없이 관찰할 수 있다.
    fetchMock.mockResolvedValueOnce(
      streamResponse('event: error\ndata: {"error":{"code":"llm_down","message":"오류"}}\n\n'),
    );

    await act(async () => {
      result.current.acceptOffer("real-a1", "web");
    });

    const streamCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/chat/stream");
    expect(streamCalls).toHaveLength(2);
    const body = JSON.parse((streamCalls[1][1] as { body: string }).body) as {
      query: string;
      mode: string;
    };
    expect(body.query).toBe("원래 질문");
    expect(body.mode).toBe("web");
    expect(result.current.messages.find((m) => m.id === "real-a1")?.offerConsumed).toBe(true);

    // Second click is a no-op — the offer is already consumed.
    // 두 번째 클릭은 no-op — 제안이 이미 소비됐다.
    await act(async () => {
      result.current.acceptOffer("real-a1", "plain");
    });
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/chat/stream")).toHaveLength(2);
  });

  it("does not restore offer buttons when a session is re-opened (live-stream-only)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "s1",
          title: "t",
          messages: [
            {
              id: "real-a1",
              role: "assistant",
              content: "문서 검색에 실패했습니다. 웹 검색을 시도해보시겠습니까?",
              metadata: { route: "knowledge_query", offer: "web_search" },
              created_at: "2026-01-01T00:00:01Z",
              my_feedback: null,
            },
          ],
        }),
      });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      await result.current.selectSession("s1");
    });

    expect(result.current.messages[0].offer).toBeUndefined();
  });

  // The waiting card's progress steps follow the stream's status stages (CRLF, as the API sends).
  // 대기 카드의 진행 단계는 스트림 status 단계를 따른다 (API처럼 CRLF).
  it("tracks the stream's stage for the progress steps and clears it when the turn ends", async () => {
    const encoder = new TextEncoder();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [] }) })
      .mockResolvedValueOnce(new Response(body, { headers: { "content-type": "text/event-stream" } }))
      .mockResolvedValue({ ok: true, json: async () => ({ sessions: [], id: "s1", title: "t", messages: [] }) });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));

    await act(async () => {
      void result.current.sendMessage("질문");
    });
    expect(result.current.ragStage).toBe("routing");

    controller.enqueue(
      encoder.encode('event: status\r\ndata: {"stage":"retrieving","label":"자료를 검색하고 있어요"}\r\n\r\n'),
    );
    await waitFor(() => expect(result.current.ragStage).toBe("retrieving"));

    controller.enqueue(
      encoder.encode(
        'event: done\r\ndata: {"latency_ms":40,"model_used":"qwen3.5:9b","session_id":"s1","remaining":12}\r\n\r\n',
      ),
    );
    controller.close();
    await waitFor(() => expect(result.current.ragStage).toBeNull());
  });

  it("has no stage for a turn started by an offer button", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    offerTurnMocks(fetchMock);

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sessions"));
    await act(async () => {
      result.current.sendMessage("원래 질문");
    });
    await waitFor(() =>
      expect(result.current.messages.find((m) => m.id === "real-a1")?.offer).toBe("web_search"),
    );

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    fetchMock.mockImplementationOnce(async () => {
      await gate;
      return streamResponse('event: error\ndata: {"error":{"code":"llm_down","message":"오류"}}\n\n');
    });

    await act(async () => {
      result.current.acceptOffer("real-a1", "web");
    });
    expect(result.current.isStreaming).toBe(true);
    expect(result.current.ragStage).toBeNull();
    release();
    await waitFor(() => expect(result.current.isStreaming).toBe(false));
  });

  // The session list carries today's count, so the composer is right before any answer.
  // 세션 목록이 오늘 남은 수를 함께 줘서, 답변 전에도 입력창 표시가 맞다.
  it("takes the remaining count from the session list on load, including null for no cap", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [], remaining: null }) });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(result.current.remaining).toBeNull());
  });

  it("shows the server's count for a capped account on load", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ sessions: [], remaining: 7 }) });

    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(result.current.remaining).toBe(7));
  });

  describe("answers that outlive the page (2026-12-05)", () => {
    const json = (body: unknown) => ({ ok: true, json: async () => body });
    const sse = { "content-type": "text/event-stream" };

    function detail(
      id: string,
      status: "streaming" | "completed" | "failed",
      stage?: string,
      route = "auto",
      stageLabel?: string,
    ) {
      return {
        id,
        title: "t",
        messages: [
          {
            id: `${id}-u`,
            role: "user",
            content: "질문",
            status: "completed",
            metadata: {},
            created_at: "2026-12-05T06:00:00Z",
            my_feedback: null,
          },
          {
            id: `${id}-a`,
            role: "assistant",
            content: status === "completed" ? "답" : "",
            status,
            metadata: stage ? { route, stage, stage_label: stageLabel } : { route: "knowledge_query" },
            created_at: "2026-12-05T06:00:00Z",
            my_feedback: null,
          },
        ],
      };
    }

    function openStream() {
      const encoder = new TextEncoder();
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
      });
      return {
        body,
        push: (text: string) => controller.enqueue(encoder.encode(text)),
      };
    }

    // 운하 2027-01-02: a button turn's row carries its picked route and a stage while
    // it is written. After a refresh it shows the same fixed label as before it.
    // 운하 2027-01-02: 버튼 턴의 행은 쓰이는 동안 고른 라우트와 단계를 갖는다. 새로고침
    // 뒤에도 그 전과 같은 고정 라벨을 보여 준다.
    it.each([
      ["web_query", "웹 검색 중..."],
      ["chat", "답변을 생성하고 있어요"],
    ])("restores a %s button turn with its fixed label and no stage", async (route, label) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(json({ sessions: [] }))
        .mockResolvedValue(json(detail("s1", "streaming", "routing", route)));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        await result.current.selectSession("s1");
      });
      expect(result.current.ragLabel).toBe(label);
      expect(result.current.ragStage).toBeNull();
      expect(result.current.isStreaming).toBe(true);
    });

    // A turn the router places as chat carries "auto" while it is written, so it
    // shows the stage label like any turn.
    // 라우터가 대화로 분류한 턴은 쓰이는 동안 "auto"라서 다른 턴처럼 단계 라벨을 보인다.
    it("restores a turn the router placed itself from its saved stage", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(json({ sessions: [] }))
        .mockResolvedValue(json(detail("s1", "streaming", "routing")));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        await result.current.selectSession("s1");
      });
      expect(result.current.ragLabel).toBe("질문을 분류하고 있어요");
      expect(result.current.ragStage).toBe("routing");
    });

    // 운하 2027-01-02: a web question the router placed shows "웹 검색 중..." while
    // the web is searched; the row keeps that line, so a refresh shows it too.
    // 운하 2027-01-02: 라우터가 웹으로 분류한 질문은 웹을 검색하는 동안 "웹 검색 중..."을
    // 보인다. 행에 그 문구가 남아 있어 새로고침 뒤에도 같은 말이 보인다.
    it("restores a stage with the line saved for it", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(json({ sessions: [] }))
        .mockResolvedValue(json(detail("s1", "streaming", "retrieving", "auto", "웹 검색 중...")));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        await result.current.selectSession("s1");
      });
      expect(result.current.ragLabel).toBe("웹 검색 중...");
      expect(result.current.ragStage).toBe("retrieving");
    });

    // A refresh or a session switch lands on a chat whose answer is still being
    // written: show the progress and check again until the answer is saved.
    // 새로고침이나 세션 이동으로 답을 아직 쓰는 대화에 오면 진행을 보여 주고, 답이 저장될
    // 때까지 다시 확인한다.
    it("restores an answer still being written and checks every 3 s until it is saved", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(json({ sessions: [] }))
        .mockResolvedValueOnce(json(detail("s1", "streaming", "retrieving")))
        .mockResolvedValueOnce(json(detail("s1", "streaming", "generating")))
        .mockResolvedValueOnce(json(detail("s1", "completed")))
        .mockResolvedValue(json({ sessions: [] }));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        await result.current.selectSession("s1");
      });
      expect(result.current.messages.at(-1)?.status).toBe("streaming");
      expect(result.current.ragStage).toBe("retrieving");
      expect(result.current.ragLabel).toBe("자료를 검색하고 있어요");
      expect(result.current.isStreaming).toBe(true);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(result.current.ragStage).toBe("generating");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(result.current.messages.at(-1)).toMatchObject({ content: "답", status: "done" });
      expect(result.current.ragStage).toBeNull();
      expect(result.current.isStreaming).toBe(false);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(9000);
      });
      const detailCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/sessions/s1");
      expect(detailCalls).toHaveLength(3);
    });

    it("shows a failed answer from history as an error the user can retry", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock.mockResolvedValueOnce(json({ sessions: [] })).mockResolvedValueOnce(json(detail("s1", "failed")));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        await result.current.selectSession("s1");
      });
      expect(result.current.messages.at(-1)).toMatchObject({ status: "error", retryQuery: "질문" });
      expect(result.current.isStreaming).toBe(false);
    });

    // The server keeps writing the answer; this page just stops listening.
    // 서버는 답을 계속 쓴다. 이 화면은 듣기만 멈춘다.
    it("switching sessions mid-answer stops listening without an error", async () => {
      const stream = openStream();
      let signal: AbortSignal | undefined;
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(json({ sessions: [] }))
        .mockImplementationOnce(async (_url: string, init: RequestInit) => {
          signal = init.signal ?? undefined;
          return new Response(stream.body, { headers: sse });
        })
        .mockResolvedValueOnce(json(detail("s2", "completed")))
        .mockResolvedValue(json({ sessions: [] }));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        result.current.sendMessage("질문");
      });
      stream.push('event: session\ndata: {"session_id":"s1"}\n\n');
      await waitFor(() => expect(result.current.activeSessionId).toBe("s1"));
      expect(result.current.isStreaming).toBe(true);

      await act(async () => {
        await result.current.selectSession("s2");
      });
      expect(signal?.aborted).toBe(true);
      stream.push('event: token\ndata: {"text":"늦은 토큰"}\n\n');
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(result.current.activeSessionId).toBe("s2");
      expect(result.current.messages.map((m) => m.content)).toEqual(["질문", "답"]);
      expect(result.current.messages.some((m) => m.status === "error")).toBe(false);
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.ragStage).toBeNull();
    });

    it("a new chat can start while another chat is still answering", async () => {
      const stream = openStream();
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(json({ sessions: [] }))
        .mockResolvedValueOnce(new Response(stream.body, { headers: sse }))
        .mockResolvedValue(json({ sessions: [] }));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await act(async () => {
        result.current.sendMessage("질문");
      });
      expect(result.current.isStreaming).toBe(true);
      act(() => result.current.newChat());
      expect(result.current.messages).toEqual([]);
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.ragLabel).toBeNull();
    });

    // The sidebar used to wait for the answer; it now shows the chat as soon as the
    // server names it, marked as answering.
    // 사이드바가 답을 기다렸다. 이제 서버가 세션을 알려 주는 즉시 답변 중으로 보여 준다.
    it("puts a new chat at the top of the sidebar as soon as the server names it", async () => {
      const stream = openStream();
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(
          json({ sessions: [{ id: "s0", title: "예전 대화", last_message_at: null, message_count: 2 }] }),
        )
        .mockResolvedValueOnce(new Response(stream.body, { headers: sse }))
        .mockResolvedValue(json({ sessions: [] }));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(result.current.sessions).toHaveLength(1));
      await act(async () => {
        result.current.sendMessage("동방 청소 당번은 어떻게 정해? 그리고 청소 점검표는 어디 있어?");
      });
      stream.push('event: session\ndata: {"session_id":"s1"}\n\n');
      await waitFor(() => expect(result.current.sessions).toHaveLength(2));
      expect(result.current.sessions[0]).toMatchObject({
        id: "s1",
        // Same first 30 characters the server stores as the first title.
        // 서버가 첫 제목으로 저장하는 것과 같은 앞 30자.
        title: "동방 청소 당번은 어떻게 정해? 그리고 청소 점검표는 ",
        answering: true,
      });
      expect(result.current.sessions[1].id).toBe("s0");
    });

    it("moves a continued chat to the top of the sidebar, marked as answering", async () => {
      const stream = openStream();
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(
          json({
            sessions: [
              { id: "s0", title: "최근", last_message_at: null, message_count: 2 },
              { id: "s1", title: "이어 갈 대화", last_message_at: null, message_count: 2 },
            ],
          }),
        )
        .mockResolvedValueOnce(json(detail("s1", "completed")))
        .mockResolvedValueOnce(new Response(stream.body, { headers: sse }))
        .mockResolvedValue(json({ sessions: [] }));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(result.current.sessions).toHaveLength(2));
      await act(async () => {
        await result.current.selectSession("s1");
      });
      await act(async () => {
        result.current.sendMessage("이어서");
      });
      await waitFor(() => expect(result.current.sessions[0]).toMatchObject({ id: "s1", answering: true }));
    });

    // A refresh used to land on an empty new chat; it now reopens the chat that was
    // on screen in this tab, with its answer's progress.
    // 새로고침하면 빈 새 채팅으로 갔다. 이제 이 탭에 떠 있던 대화를 답의 진행 상태와 함께
    // 다시 연다.
    it("reopens the chat that was on screen after a refresh", async () => {
      window.sessionStorage.setItem("dajung.activeSession", "s1");
      const fetchMock = vi.fn(async (url: string) =>
        url === "/api/sessions/s1" ? json(detail("s1", "streaming", "generating")) : json({ sessions: [] }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(result.current.activeSessionId).toBe("s1"));
      expect(result.current.isStreaming).toBe(true);
      expect(result.current.ragStage).toBe("generating");
    });

    // 운하, 2027-01-01: 이용 안내's 튜토리얼 다시 보기 opened /chat on the chat this tab
    // had open, so the tutorial (empty chat only) never showed. It now starts a new chat.
    // 운하 2027-01-01: 이용 안내의 튜토리얼 다시 보기가 이 탭에 열려 있던 대화로 /chat을
    // 열어서, 빈 채팅에서만 뜨는 튜토리얼이 안 나왔다. 이제 새 채팅으로 시작한다.
    it("starts on a new chat, not the one on screen, for a tutorial replay", async () => {
      window.sessionStorage.setItem("dajung.activeSession", "s1");
      window.history.replaceState(null, "", "/chat?tutorial=1");
      const fetchMock = vi.fn(async (url: string) =>
        url === "/api/sessions/s1"
          ? json(detail("s1", "completed"))
          : json({ sessions: [{ id: "s1", title: "보던 대화", last_message_at: null, message_count: 2 }] }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(result.current.sessions).toHaveLength(1));
      expect(result.current.activeSessionId).toBeNull();
      expect(result.current.messages).toHaveLength(0);
      expect(fetchMock).not.toHaveBeenCalledWith("/api/sessions/s1");
      expect(window.sessionStorage.getItem("dajung.activeSession")).toBeNull();
    });

    it("remembers the chat on screen for this tab only", async () => {
      const fetchMock = vi.fn(async (url: string) =>
        url === "/api/sessions/s1" ? json(detail("s1", "completed")) : json({ sessions: [] }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useChatStream());
      await act(async () => {
        await result.current.selectSession("s1");
      });
      expect(window.sessionStorage.getItem("dajung.activeSession")).toBe("s1");
      act(() => result.current.newChat());
      expect(window.sessionStorage.getItem("dajung.activeSession")).toBeNull();
    });

    it("re-reads the session list every 5 s while some chat is answering", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const busy = { id: "s1", title: "답변 중", last_message_at: null, message_count: 2, answering: true };
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce(json({ sessions: [busy] }))
        .mockResolvedValueOnce(json({ sessions: [{ ...busy, answering: false }] }))
        .mockResolvedValue(json({ sessions: [] }));

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(result.current.sessions[0]?.answering).toBe(true));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(result.current.sessions[0]?.answering).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  // 운하, 2026-12-05: rename a chat from the sidebar; the list shows the new name at once.
  // 운하 2026-12-05: 사이드바에서 대화 이름을 바꾸면 목록에 바로 보인다.
  describe("renameSession", () => {
    const list = {
      sessions: [{ id: "s1", title: "자동 제목", last_message_at: null, message_count: 2 }],
    };

    it("sends the new name and shows the saved one", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => list })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "s1", title: "회비 정리" }) });

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(result.current.sessions[0]?.title).toBe("자동 제목"));

      await act(async () => {
        await result.current.renameSession("s1", "회비 정리");
      });

      expect(fetchMock).toHaveBeenLastCalledWith("/api/sessions/s1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "회비 정리" }),
      });
      expect(result.current.sessions[0]?.title).toBe("회비 정리");
    });

    it("puts the old name back when saving fails", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => list })
        .mockResolvedValueOnce({ ok: false, json: async () => ({}) });

      const { result } = renderHook(() => useChatStream());
      await waitFor(() => expect(result.current.sessions[0]?.title).toBe("자동 제목"));

      await act(async () => {
        await result.current.renameSession("s1", "회비 정리");
      });

      expect(result.current.sessions[0]?.title).toBe("자동 제목");
    });
  });
});
