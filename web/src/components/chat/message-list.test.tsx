import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MessageList, copyableAnswer, pickLabel } from "./message-list";
import type { ChatMessage } from "@/lib/chat-types";
import type { SharedFile } from "@/types/files";

afterEach(() => {
  cleanup();
});

function doneAssistant(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "real-id-1",
    role: "assistant",
    content: "답변입니다",
    status: "done",
    myFeedback: null,
    ...overrides,
  };
}

describe("MessageList feedback buttons (webapp-spec S14)", () => {
  it("shows 👍/👎 for a done assistant message with a real id", () => {
    render(<MessageList messages={[doneAssistant()]} onFeedback={vi.fn()} />);
    expect(screen.getByRole("button", { name: "좋아요" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "싫어요" })).toBeInTheDocument();
  });

  it("hides feedback buttons while streaming", () => {
    render(
      <MessageList
        messages={[doneAssistant({ status: "streaming", content: "아직 스트리밍 중" })]}
        onFeedback={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "좋아요" })).not.toBeInTheDocument();
  });

  it("hides feedback buttons for a turn-local id not yet swapped for the real one", () => {
    render(<MessageList messages={[doneAssistant({ id: "turn-123-assistant" })]} onFeedback={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "좋아요" })).not.toBeInTheDocument();
  });

  it("hides feedback buttons when onFeedback is not provided", () => {
    render(<MessageList messages={[doneAssistant()]} />);
    expect(screen.queryByRole("button", { name: "좋아요" })).not.toBeInTheDocument();
  });

  it("calls onFeedback with 1 on thumbs-up click and -1 on thumbs-down click", async () => {
    const user = userEvent.setup();
    const onFeedback = vi.fn();
    render(<MessageList messages={[doneAssistant()]} onFeedback={onFeedback} />);

    await user.click(screen.getByRole("button", { name: "좋아요" }));
    expect(onFeedback).toHaveBeenCalledWith("real-id-1", 1);

    await user.click(screen.getByRole("button", { name: "싫어요" }));
    expect(onFeedback).toHaveBeenCalledWith("real-id-1", -1);
  });

  it("marks the active rating as pressed", () => {
    render(<MessageList messages={[doneAssistant({ myFeedback: 1 })]} onFeedback={vi.fn()} />);
    expect(screen.getByRole("button", { name: "좋아요" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "싫어요" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("MessageList web-fallback offer buttons (webapp-spec S27)", () => {
  const offerMessage = () =>
    doneAssistant({
      content: "문서 검색에 실패했습니다. 웹 검색을 시도해보시겠습니까?",
      offer: "web_search",
      retryQuery: "원래 질문",
    });

  it("renders both offer buttons under a done message with offer web_search", () => {
    render(<MessageList messages={[offerMessage()]} onAcceptOffer={vi.fn()} />);
    expect(screen.getByRole("button", { name: "웹에서 검색" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "그냥 답변 받기" })).toBeEnabled();
  });

  it("hides offer buttons when the message carries no offer", () => {
    render(<MessageList messages={[doneAssistant()]} onAcceptOffer={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "웹에서 검색" })).not.toBeInTheDocument();
  });

  it("calls onAcceptOffer with the picked mode", async () => {
    const user = userEvent.setup();
    const onAcceptOffer = vi.fn();
    render(<MessageList messages={[offerMessage()]} onAcceptOffer={onAcceptOffer} />);

    await user.click(screen.getByRole("button", { name: "웹에서 검색" }));
    expect(onAcceptOffer).toHaveBeenCalledWith("real-id-1", "web");

    await user.click(screen.getByRole("button", { name: "그냥 답변 받기" }));
    expect(onAcceptOffer).toHaveBeenCalledWith("real-id-1", "plain");
  });

  it("disables both buttons once the offer is consumed", () => {
    render(
      <MessageList messages={[{ ...offerMessage(), offerConsumed: true }]} onAcceptOffer={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "웹에서 검색" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "그냥 답변 받기" })).toBeDisabled();
  });

  it("disables both buttons while another stream is in flight (offerLocked)", () => {
    render(<MessageList messages={[offerMessage()]} onAcceptOffer={vi.fn()} offerLocked />);
    expect(screen.getByRole("button", { name: "웹에서 검색" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "그냥 답변 받기" })).toBeDisabled();
  });
});

describe("MessageList web citations (webapp-spec S27)", () => {
  it("renders kind:web citations as external links with noopener", () => {
    render(
      <MessageList
        messages={[
          doneAssistant({
            content: "(웹 검색 결과 — 동아리 내부 자료 아님)\n웹 답변",
            citations: [
              { kind: "web", title: "다도 소개", url: "https://example.com/tea" },
              { kind: "web", title: "차 역사", url: "https://example.com/history" },
            ],
          }),
        ]}
      />,
    );
    const link = screen.getByRole("link", { name: "다도 소개" });
    expect(link).toHaveAttribute("href", "https://example.com/tea");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "차 역사" })).toBeInTheDocument();
  });

  it("treats citations without kind as doc items (backward compat)", () => {
    render(
      <MessageList
        messages={[
          doneAssistant({
            content: "근거 있는 답변 [1]",
            citations: [
              {
                marker: 1,
                source_file: "운영문서.md",
                locator: "3장",
                category: "지식",
                semester: null,
                snippet: "발췌",
              },
            ],
          }),
        ]}
      />,
    );
    // Doc badge renders as an inline [1] button, and no web link list appears.
    // doc 배지는 인라인 [1] 버튼으로 렌더되고, 웹 링크 리스트는 나오지 않는다.
    expect(screen.getByRole("button", { name: "[1]" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("MessageList doc citation badges", () => {
  function doc(marker: number, source_file: string) {
    return { kind: "doc" as const, marker, source_file, locator: "", category: "지식", semester: null, snippet: "" };
  }

  // cite.py lists only the sources the answer used, in first-appearance order, each
  // with its marker. Live 2026-12-05: markers [3][4][5] showed [3] as source 5 and
  // [4]/[5] as bare "#cite-n" links ("[5]4" on screen for "[3][4]").
  // cite.py는 답이 쓴 출처만 처음 나온 순서로, 각각 marker와 함께 준다. 2026-12-05 실제:
  // [3][4][5]에서 [3]이 5번 자료로, [4]·[5]가 "#cite-n" 맨 링크로 보였다(원문 "[3][4]"가
  // 화면에 "[5]4").
  it("finds each badge's source by its marker, not by its position", async () => {
    const user = userEvent.setup();
    render(
      <MessageList
        messages={[
          doneAssistant({
            content: "회비는 2만 원이다.[3][4] 장부는 공유한다 [5].",
            citations: [doc(3, "회칙.md"), doc(4, "예산안.md"), doc(5, "인수인계.md")],
          }),
        ]}
      />,
    );
    expect(screen.getAllByRole("button", { name: /^\[\d\]$/ }).map((b) => b.textContent)).toEqual([
      "[3]",
      "[4]",
      "[5]",
    ]);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    await user.hover(screen.getByRole("button", { name: "[3]" }));
    expect(await screen.findByText("회칙.md")).toBeInTheDocument();
  });

  it("shows a marker with no source as plain text, not a dead link", () => {
    render(<MessageList messages={[doneAssistant({ content: "근거 없는 표시 [7].", citations: [] })]} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText(/\[7\]/)).toBeInTheDocument();
  });
});

describe("MessageList message time (webapp-spec S29)", () => {
  // Pin the clock so "5분 전" never depends on the real wall clock (PR #55 review d).
  // "5분 전"이 실제 벽시계에 기대지 않도록 시계를 고정한다 (PR #55 리뷰 d).
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-14T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders createdAt as relative time inside <time dateTime> for user and assistant messages", () => {
    const fiveMinutesAgo = "2026-09-14T11:55:00.000Z";
    const { container } = render(
      <MessageList
        messages={[
          { id: "u1", role: "user", content: "질문", status: "done", createdAt: fiveMinutesAgo },
          doneAssistant({ createdAt: fiveMinutesAgo }),
        ]}
        onFeedback={vi.fn()}
      />,
    );
    const times = container.querySelectorAll("time");
    expect(times).toHaveLength(2);
    for (const time of Array.from(times)) {
      expect(time).toHaveAttribute("dateTime", fiveMinutesAgo);
      expect(time).toHaveTextContent("5분 전");
    }
    // Assistant time shares the footer row with the feedback buttons.
    // assistant 시각은 피드백 버튼과 같은 푸터 줄에 있다.
    expect(screen.getByRole("button", { name: "좋아요" }).parentElement?.parentElement).toContainElement(
      times[1],
    );
  });

  it("puts the time before the feedback buttons in a height-locked footer row", () => {
    const createdAt = "2026-09-14T11:59:30.000Z";
    const { container, rerender } = render(
      <MessageList messages={[doneAssistant({ id: "turn-1-assistant", createdAt })]} onFeedback={vi.fn()} />,
    );
    // At done the id is still turn-local: time only, in a row already at button height.
    // done 시점엔 id가 아직 턴 로컬: 시각만 있고 줄은 이미 버튼 높이다.
    const earlyTime = container.querySelector("time");
    expect(earlyTime?.parentElement).toHaveClass("min-h-6");
    expect(screen.queryByRole("button", { name: "좋아요" })).not.toBeInTheDocument();

    // After refreshMessages swaps in the real id, the buttons append after the time.
    // refreshMessages가 실제 id로 바꾼 뒤 버튼은 시각 뒤에 덧붙는다.
    rerender(<MessageList messages={[doneAssistant({ createdAt })]} onFeedback={vi.fn()} />);
    const time = container.querySelector("time");
    const thumbsUp = screen.getByRole("button", { name: "좋아요" });
    expect(time?.parentElement).toHaveClass("min-h-6");
    expect(time?.compareDocumentPosition(thumbsUp) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("keeps the assistant footer (time included) until the turn is done", () => {
    const createdAt = "2026-09-14T11:59:30.000Z";
    const { container } = render(
      <MessageList
        messages={[
          { id: "u1", role: "user", content: "질문", status: "done", createdAt },
          doneAssistant({ status: "streaming", content: "부분 답변", createdAt }),
        ]}
        onFeedback={vi.fn()}
      />,
    );
    // Only the user bubble shows a time while the assistant is still streaming.
    // assistant가 스트리밍 중인 동안은 user 말풍선에만 시각이 보인다.
    const times = container.querySelectorAll("time");
    expect(times).toHaveLength(1);
    expect(times[0]).toHaveAttribute("dateTime", createdAt);
    expect(screen.queryByRole("button", { name: "좋아요" })).not.toBeInTheDocument();
  });

  it("renders no time for an unparseable createdAt", () => {
    const { container } = render(
      <MessageList messages={[doneAssistant({ createdAt: "not-a-date" })]} onFeedback={vi.fn()} />,
    );
    expect(container.querySelector("time")).toBeNull();
    expect(container.textContent).not.toContain("NaN");
    expect(screen.getByRole("button", { name: "좋아요" })).toBeInTheDocument();
  });

  it("renders no time when createdAt is absent", () => {
    const { container } = render(
      <MessageList
        messages={[{ id: "u1", role: "user", content: "질문", status: "done" }, doneAssistant()]}
        onFeedback={vi.fn()}
      />,
    );
    expect(container.querySelector("time")).toBeNull();
    // Feedback buttons still render on their own in the footer row.
    // 피드백 버튼은 푸터 줄에 단독으로 여전히 렌더된다.
    expect(screen.getByRole("button", { name: "좋아요" })).toBeInTheDocument();
  });
});

describe("MessageList paid badge (ADR-033)", () => {
  it("shows the paid badge under a paid answer", () => {
    render(
      <MessageList
        messages={[doneAssistant({ paidUntil: "2026-12-08T06:42:00+00:00" })]}
        onFeedback={vi.fn()}
      />,
    );
    expect(screen.getByText("유료 모델(Claude) · 15:42까지")).toBeInTheDocument();
  });

  it("shows no paid badge on a local answer", () => {
    render(<MessageList messages={[doneAssistant()]} onFeedback={vi.fn()} />);
    expect(screen.queryByText(/유료 모델/)).not.toBeInTheDocument();
  });
});

// 2026-12-10: a new 👎 opens an optional "why" box; its text goes to the owner's 피드백 tab.
// 2026-12-10: 새 👎는 선택 "왜" 상자를 연다. 그 글은 운영자 피드백 탭으로 간다.
describe("MessageList 👎 reason box", () => {
  it("opens on a new 👎 and sends the picks with the note", async () => {
    const user = userEvent.setup();
    const onFeedbackReason = vi.fn().mockResolvedValue(true);
    render(
      <MessageList messages={[doneAssistant()]} onFeedback={vi.fn()} onFeedbackReason={onFeedbackReason} />,
    );

    await user.click(screen.getByRole("button", { name: "싫어요" }));
    expect(screen.getByRole("button", { name: "보내기" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "오래된 정보" }));
    await user.type(screen.getByLabelText("아쉬운 점 메모"), "금요일 6시예요");
    await user.click(screen.getByRole("button", { name: "보내기" }));

    expect(onFeedbackReason).toHaveBeenCalledWith("real-id-1", "[오래된 정보] 금요일 6시예요");
    expect(await screen.findByText("고마워요! 자료를 고칠 때 참고할게요.")).toBeInTheDocument();
  });

  it("does not open on 👍 or when 👎 was already chosen", async () => {
    const user = userEvent.setup();
    const props = { onFeedback: vi.fn(), onFeedbackReason: vi.fn() };
    const { rerender } = render(<MessageList messages={[doneAssistant()]} {...props} />);
    await user.click(screen.getByRole("button", { name: "좋아요" }));
    expect(screen.queryByRole("group", { name: "아쉬운 점" })).not.toBeInTheDocument();

    rerender(<MessageList messages={[doneAssistant({ myFeedback: -1 })]} {...props} />);
    await user.click(screen.getByRole("button", { name: "싫어요" }));
    expect(screen.queryByRole("group", { name: "아쉬운 점" })).not.toBeInTheDocument();
  });

  it("keeps the text and says so when sending fails; 건너뛰기 closes it", async () => {
    const user = userEvent.setup();
    render(
      <MessageList
        messages={[doneAssistant()]}
        onFeedback={vi.fn()}
        onFeedbackReason={vi.fn().mockResolvedValue(false)}
      />,
    );
    await user.click(screen.getByRole("button", { name: "싫어요" }));
    await user.click(screen.getByRole("button", { name: "틀린 정보" }));
    await user.click(screen.getByRole("button", { name: "보내기" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("보내지 못했어요");
    expect(screen.getByRole("button", { name: "틀린 정보" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "건너뛰기" }));
    expect(screen.queryByRole("group", { name: "아쉬운 점" })).not.toBeInTheDocument();
  });
});

// 운하 2026-12-15: answers without a box, capped at 48rem, and one source chip per
// cited file with its markers; the chip opens the same card as the inline [n].
// 운하 2026-12-15: 상자 없는 답, 글 폭 48rem, 인용한 파일마다 번호를 단 출처 칩 하나.
// 칩은 인라인 [n]과 같은 카드를 연다.
describe("MessageList answer look and source chips (2026-12-15)", () => {
  function doc(marker: number, source_file: string, snippet = "") {
    return { kind: "doc" as const, marker, source_file, locator: "", category: "지식", semester: null, snippet };
  }

  it("renders the answer without a box, capped for reading", () => {
    render(<MessageList messages={[doneAssistant()]} />);
    const answer = document.querySelector("[data-answer]");
    expect(answer).toHaveClass("max-w-3xl");
    expect(answer).not.toHaveClass("border");
  });

  it("groups citations into one chip per file, markers in order", async () => {
    const user = userEvent.setup();
    render(
      <MessageList
        messages={[
          doneAssistant({
            content: "녹차는 70도.[1] 홍차는 95도.[2] 녹차는 2분.[3]",
            citations: [doc(1, "녹차.md", "70도 물"), doc(2, "홍차.md"), doc(3, "녹차.md", "2분 우림")],
          }),
        ]}
      />,
    );
    const chips = screen.getAllByRole("button", { name: /^출처 / });
    expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual(["출처 [1][3] 녹차.md", "출처 [2] 홍차.md"]);
    await user.click(chips[0]);
    expect(await screen.findByText("2분 우림")).toBeInTheDocument();
    expect(screen.getByText("70도 물")).toBeInTheDocument();
  });

  it("shows no chips while streaming or without doc sources", () => {
    render(
      <MessageList
        messages={[
          doneAssistant({ id: "a", status: "streaming", citations: [doc(1, "녹차.md")] }),
          doneAssistant({ id: "b", citations: [{ kind: "web", title: "웹", url: "https://example.com" }] as never }),
        ]}
      />,
    );
    expect(screen.queryByRole("button", { name: /^출처 / })).toBeNull();
  });
});

// 2026-12-15 chat micro-polish: copy next to 👍 👎, and no gap between a citation
// badge and the punctuation after it.
// 2026-12-15 채팅 다듬기: 👍 👎 옆 복사, 인용 배지와 뒤따르는 문장 부호 사이 빈칸 없음.
describe("MessageList copy and citation spacing (2026-12-15)", () => {
  function doc(marker: number) {
    return { kind: "doc" as const, marker, source_file: "회칙.md", locator: "", category: "지식", semester: null, snippet: "" };
  }

  it("copies the answer without [n] markers and says 복사됨", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(<MessageList messages={[doneAssistant({ content: "회비는 2만 원입니다 [2]. 끝[3][4]", citations: [doc(2)] })]} />);
    await user.click(screen.getByRole("button", { name: "답 복사" }));
    expect(writeText).toHaveBeenCalledWith("회비는 2만 원입니다. 끝");
    expect(await screen.findByText("복사됨")).toBeInTheDocument();
  });

  it("leaves no space before the punctuation when a marker had one", () => {
    expect(copyableAnswer("가집니다 [2] . 따릅니다 [3] , 끝 [2][3] .")).toBe("가집니다. 따릅니다, 끝.");
  });

  it("says so when the copy fails", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<MessageList messages={[doneAssistant()]} />);
    await user.click(screen.getByRole("button", { name: "답 복사" }));
    expect(await screen.findByText("복사하지 못했습니다")).toBeInTheDocument();
  });

  it("puts the period right after the badge", () => {
    const { container } = render(<MessageList messages={[doneAssistant({ content: "가집니다 [2] .", citations: [doc(2)] })]} />);
    const paragraph = container.querySelector(".markdown-content p");
    expect(paragraph?.textContent).toBe("가집니다 [2].");
  });
});

// 운하, 2027-01-01: while picking messages for an export each saved message has a
// checkbox, and the per-answer actions step aside.
// 운하 2027-01-01: 내보낼 메시지를 고르는 동안 저장된 메시지마다 체크 칸이 있고, 답마다
// 있던 동작은 비켜 준다.
describe("MessageList picking for an export (2027-01-01)", () => {
  const question: ChatMessage = { id: "q1", role: "user", content: "녹차는 몇 도에 우려요?", status: "done" };
  const answer = doneAssistant({ id: "a1", content: "70도 안팎이 좋습니다.", followUps: ["홍차는요?"] });

  function renderPicking(messages: ChatMessage[], picked: string[] = [], onToggle = vi.fn()) {
    render(
      <MessageList
        messages={messages}
        onFeedback={vi.fn()}
        onFollowUp={vi.fn()}
        pick={{ picked: new Set(picked), onToggle }}
      />,
    );
    return onToggle;
  }

  it("shows no checkbox outside picking", () => {
    render(<MessageList messages={[question, answer]} onFeedback={vi.fn()} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("gives my question and a finished answer a checkbox named after the message", () => {
    renderPicking([question, answer], ["a1"]);
    expect(screen.getByRole("checkbox", { name: "내 질문: 녹차는 몇 도에 우려요?" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "다정 AI 답: 70도 안팎이 좋습니다." })).toBeChecked();
  });

  it("toggles from the checkbox and from a press anywhere on the message", async () => {
    const user = userEvent.setup();
    const onToggle = renderPicking([question, answer]);
    await user.click(screen.getByRole("checkbox", { name: /^내 질문/ }));
    expect(onToggle).toHaveBeenLastCalledWith("q1");
    await user.click(screen.getByText("70도 안팎이 좋습니다."));
    expect(onToggle).toHaveBeenLastCalledWith("a1");
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it("makes the message itself inert and hides copy, 👍/👎 and follow-ups", () => {
    renderPicking([question, answer]);
    expect(screen.getByText("70도 안팎이 좋습니다.").closest("[inert]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "답 복사" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "좋아요" })).not.toBeInTheDocument();
    expect(screen.queryByText("홍차는요?")).not.toBeInTheDocument();
  });

  it("offers no checkbox for an answer still being written, a failed one, or an unsaved turn", () => {
    renderPicking([
      doneAssistant({ id: "a2", status: "streaming", content: "쓰는 중" }),
      doneAssistant({ id: "a3", status: "error", content: "", errorMessage: "오류" }),
      doneAssistant({ id: "turn-9-assistant" }),
    ]);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("쓰는 중").closest("[inert]")).not.toBeNull();
  });

  it("shortens a long message in the checkbox name", () => {
    const long = "가".repeat(60);
    expect(pickLabel({ ...question, content: `${long}\n둘째 줄` })).toBe(`내 질문: ${"가".repeat(40)}…`);
  });
});

describe("MessageList created file (운하 2027-01-01)", () => {
  const createdFile = {
    sessionId: "s1",
    messageId: "real-id-1",
    title: "신입 부원 안내문",
    createdOn: "2027-01-01",
    formats: ["docx" as const, "pdf" as const],
  };

  it("shows the file card under the reply, with the 제작 pill", () => {
    render(
      <MessageList
        messages={[
          doneAssistant({
            content: "'신입 부원 안내문' 문서를 만들었어요.",
            route: "create_request",
            createdFile,
          }),
        ]}
      />,
    );
    expect(screen.getByText("제작")).toBeInTheDocument();
    expect(screen.getByText("'신입 부원 안내문' 문서를 만들었어요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "신입 부원 안내문 Word 파일 받기" })).toHaveAttribute(
      "href",
      "/api/sessions/s1/messages/real-id-1/file?format=docx",
    );
    expect(screen.getByRole("button", { name: "신입 부원 안내문 미리 보기" })).toBeInTheDocument();
  });

  it("shows no card for an answer without a file", () => {
    render(<MessageList messages={[doneAssistant()]} />);
    expect(screen.queryByRole("button", { name: /미리 보기/ })).not.toBeInTheDocument();
  });
});

describe("MessageList shared files named in the cited notes (운하 2027-01-01)", () => {
  const form: SharedFile = {
    id: "form",
    name: "신청서 서식.hwp",
    note: null,
    ext: "hwp",
    size: 2048,
    has_thumbnail: false,
    created_at: "2027-01-01T00:00:00Z",
  };

  it("shows a download card under the answer that names the file, and only there", () => {
    render(
      <MessageList
        messages={[doneAssistant({ sharedFileIds: ["form"] }), doneAssistant({ id: "real-id-2" })]}
        sharedFiles={[form]}
      />,
    );
    const links = screen.getAllByRole("link", { name: /신청서 서식\.hwp/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/api/shared-files/form/download");
  });

  it("shows nothing for a file that is no longer shared", () => {
    render(<MessageList messages={[doneAssistant({ sharedFileIds: ["gone"] })]} sharedFiles={[form]} />);
    expect(screen.queryByText("자료에 나온 공유 파일")).not.toBeInTheDocument();
  });

  it("steps aside while messages are being picked", () => {
    render(
      <MessageList
        messages={[doneAssistant({ sharedFileIds: ["form"] })]}
        sharedFiles={[form]}
        pick={{ picked: new Set(), onToggle: vi.fn() }}
      />,
    );
    expect(screen.queryByRole("link", { name: /신청서 서식/ })).not.toBeInTheDocument();
  });
});
