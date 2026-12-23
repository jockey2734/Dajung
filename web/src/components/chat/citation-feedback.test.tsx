import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CitationBadge } from "@/components/chat/citation-badge";
import { SourceChips } from "@/components/chat/source-chips";
import { MessageList } from "@/components/chat/message-list";
import type { ChatMessage, DocCitation } from "@/lib/chat-types";

const C1: DocCitation = {
  kind: "doc",
  marker: 1,
  source_file: "회비.md",
  locator: "2절",
  category: "규칙",
  semester: "2026-1",
  snippet: "학기당 2만원",
};
const C2: DocCitation = { ...C1, marker: 2, locator: "3절", snippet: "계좌 안내" };

afterEach(cleanup);

describe("citation 안 맞아요 toggle", () => {
  it("shows a toggle in the citation badge card and reflects the marked state", async () => {
    const onMarkWrong = vi.fn();
    const { rerender } = render(
      <CitationBadge citation={C1} markedWrong={false} onMarkWrong={onMarkWrong} />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });

    const toggle = await screen.findByRole("button", { name: "안 맞아요" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(onMarkWrong).toHaveBeenCalledTimes(1);

    rerender(<CitationBadge citation={C1} markedWrong onMarkWrong={onMarkWrong} />);
    expect(screen.getByRole("button", { name: "안 맞아요 표시함" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("puts one toggle per citation row in the source chip card", async () => {
    const onToggle = vi.fn();
    render(
      <SourceChips
        citations={[C1, C2]}
        citationFeedback={{ marked: [2], onToggle }}
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: /출처 \[1\]\[2\] 회비\.md/ }), {
      pointerType: "touch",
    });

    const toggles = await screen.findAllByRole("button", { name: /안 맞아요/ });
    expect(toggles).toHaveLength(2);
    expect(toggles[0]).toHaveAccessibleName("안 맞아요");
    expect(toggles[0]).toHaveAttribute("aria-pressed", "false");
    expect(toggles[1]).toHaveAccessibleName("안 맞아요 표시함");
    expect(toggles[1]).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(toggles[0]);
    expect(onToggle).toHaveBeenCalledWith(1);
  });

  it("passes the answer id and marker from MessageList, and hides it for turn-local ids", async () => {
    const onCitationFeedback = vi.fn();
    const message: ChatMessage = {
      id: "real-id-1",
      role: "assistant",
      content: "답변입니다 [1]",
      status: "done",
      myFeedback: null,
      citations: [C1],
      citationFeedbackMarkers: [],
    };
    render(<MessageList messages={[message]} onCitationFeedback={onCitationFeedback} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    fireEvent.click(await screen.findByRole("button", { name: "안 맞아요" }));
    expect(onCitationFeedback).toHaveBeenCalledWith("real-id-1", 1);
    cleanup();

    render(
      <MessageList
        messages={[{ ...message, id: "turn-1-assistant" }]}
        onCitationFeedback={onCitationFeedback}
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    await screen.findByText("학기당 2만원");
    expect(screen.queryByRole("button", { name: /안 맞아요/ })).not.toBeInTheDocument();
  });
});

// A phone tap as browsers deliver it: touch pointer events first, then the mouse events
// they make up, where mousedown moves focus (Chrome on Android also focuses a tapped
// button), then click.
// 브라우저가 전하는 휴대폰 탭: 터치 포인터 이벤트 다음에 그것이 만든 마우스 이벤트가 오고,
// mousedown이 초점을 옮긴 뒤(안드로이드 Chrome은 탭한 버튼에도 초점을 준다) click이 온다.
function tap(element: HTMLElement) {
  fireEvent.pointerDown(element, { pointerType: "touch" });
  fireEvent.pointerUp(element, { pointerType: "touch" });
  fireEvent.mouseDown(element);
  act(() => element.focus());
  fireEvent.mouseUp(element);
  fireEvent.click(element);
}

// Longer than the hover card's close delay (300 ms), so a pending close would have run.
// 호버 카드의 닫힘 지연(300 ms)보다 길게. 닫힘이 걸려 있었다면 이미 실행됐다.
const pastCloseDelay = () => act(() => new Promise((resolve) => setTimeout(resolve, 450)));

const ANSWER: ChatMessage = {
  id: "real-id-1",
  role: "assistant",
  content: "답변입니다 [1]",
  status: "done",
  myFeedback: null,
  citations: [C1],
  citationFeedbackMarkers: [],
};

// The chat as the page runs it: a mark updates the message list right away (the
// optimistic update in useChatStream), so the whole answer re-renders.
// 페이지가 돌리는 채팅 그대로: 표시가 메시지 목록을 바로 바꾸고(useChatStream의 낙관적
// 갱신), 답 전체가 다시 그려진다.
function LiveChat({ onSave, followUps }: { onSave: (marker: number) => void; followUps?: string[] }) {
  const [marked, setMarked] = useState<number[]>([]);
  return (
    <MessageList
      messages={[{ ...ANSWER, citationFeedbackMarkers: marked, followUps }]}
      onFollowUp={() => {}}
      onCitationFeedback={(_id, marker) => {
        onSave(marker);
        setMarked((prev) => (prev.includes(marker) ? prev.filter((m) => m !== marker) : [...prev, marker]));
      }}
    />
  );
}

describe("tapping 안 맞아요 on a phone (2026-12-24)", () => {
  it("saves the mark and keeps the badge card open, now marked", async () => {
    const onSave = vi.fn();
    render(<LiveChat onSave={onSave} />);
    const badge = screen.getByRole("button", { name: "[1]" });
    tap(badge);
    tap(await screen.findByRole("button", { name: "안 맞아요" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(1);
    // The same badge, not a remounted one, so its card is still there.
    // 다시 마운트된 것이 아니라 같은 배지라서 카드가 그대로 있다.
    expect(screen.getByRole("button", { name: "[1]" })).toBe(badge);
    expect(screen.getByRole("button", { name: "안 맞아요 표시함" })).toHaveAttribute("aria-pressed", "true");
    await pastCloseDelay();
    expect(screen.getByRole("button", { name: "안 맞아요 표시함" })).toBeInTheDocument();
    expect(badge).toHaveAttribute("data-state", "open");
  });

  it("keeps the source chip card open after the tap, with that row marked", async () => {
    const onToggle = vi.fn();
    function LiveChips() {
      const [marked, setMarked] = useState<number[]>([]);
      return (
        <SourceChips
          citations={[C1, C2]}
          citationFeedback={{
            marked,
            onToggle: (marker) => {
              onToggle(marker);
              setMarked((prev) => [...prev, marker]);
            },
          }}
        />
      );
    }
    render(<LiveChips />);
    tap(screen.getByRole("button", { name: /출처 \[1\]\[2\] 회비\.md/ }));
    const [first] = await screen.findAllByRole("button", { name: "안 맞아요" });
    tap(first);

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith(1);
    await pastCloseDelay();
    expect(screen.getByRole("button", { name: "안 맞아요 표시함" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "안 맞아요" })).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps an open card when the chat re-renders for something else", async () => {
    const { rerender } = render(<LiveChat onSave={vi.fn()} />);
    const badge = screen.getByRole("button", { name: "[1]" });
    tap(badge);
    await screen.findByRole("button", { name: "안 맞아요" });

    // Follow-up chips arriving re-render the answer.
    // 후속 질문 칩이 도착하면 답이 다시 그려진다.
    rerender(<LiveChat onSave={vi.fn()} followUps={["테스트 질문"]} />);
    expect(screen.getByRole("button", { name: "[1]" })).toBe(badge);
    expect(screen.getByRole("button", { name: "안 맞아요" })).toBeInTheDocument();
  });

  it("still closes the card when focus leaves for somewhere else", async () => {
    render(
      <>
        <CitationBadge citation={C1} onMarkWrong={vi.fn()} />
        <button type="button">다른 곳</button>
      </>,
    );
    tap(screen.getByRole("button", { name: "[1]" }));
    await screen.findByRole("button", { name: "안 맞아요" });

    act(() => screen.getByRole("button", { name: "다른 곳" }).focus());
    await pastCloseDelay();
    expect(screen.queryByRole("button", { name: "안 맞아요" })).not.toBeInTheDocument();
  });

  it("works the same with a mouse: hover opens, the click saves, the card stays", async () => {
    const onSave = vi.fn();
    render(<LiveChat onSave={onSave} />);
    const badge = screen.getByRole("button", { name: "[1]" });
    fireEvent.pointerEnter(badge, { pointerType: "mouse" });
    const toggle = await screen.findByRole("button", { name: "안 맞아요" });
    fireEvent.pointerLeave(badge, { pointerType: "mouse" });
    fireEvent.pointerEnter(toggle, { pointerType: "mouse" });
    fireEvent.click(toggle);

    expect(onSave).toHaveBeenCalledWith(1);
    await pastCloseDelay();
    expect(screen.getByRole("button", { name: "안 맞아요 표시함" })).toBeInTheDocument();
  });
});
