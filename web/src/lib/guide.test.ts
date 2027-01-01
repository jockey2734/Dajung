import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guideCards, ROLE_COLUMNS, searchCards, topicsFor } from "@/lib/guide";

const text = (role: Parameters<typeof guideCards>[0]) =>
  guideCards(role)
    .flatMap((card) => [card.title, card.lead ?? "", ...card.points, ...card.callouts.map((c) => c.text)])
    .join("\n");

describe("guide cards by role (ADR-034, 2026-12-13)", () => {
  // 운하 2027-01-02: everyone has web search, members too.
  // 운하 2027-01-02: 부원을 포함해 모두가 웹 검색을 쓴다.
  it("tells every role what happens when the club material has no answer", () => {
    for (const role of ["member", "staff", "president", "owner", null] as const) {
      expect(text(role)).toMatch(/찾지 못하면 웹에서 찾아볼지 물어봅니다/);
      expect(text(role)).toMatch(/바로 웹에서 찾아 출처와 함께 답합니다/);
      expect(text(role)).not.toMatch(/일반 답변/);
    }
  });

  it("never writes a limit number", () => {
    for (const role of ["member", "staff", "owner"] as const) {
      expect(text(role)).not.toMatch(/\d+\s*회/);
    }
  });

  it("gives members photos, a view-only pantry and the 집행부 note, but no docs or admin", () => {
    const cards = guideCards("member");
    expect(topicsFor(cards)).toEqual(["all", "ask", "pantry", "history", "account"]);
    expect(text("member")).toMatch(/사진 버튼으로/);
    expect(text("member")).toMatch(/찻장 편집.*허락하면/);
    expect(text("member")).toMatch(/동아리 규칙·인수인계·지난 연혁은 집행부에/);
    expect(text("member")).not.toMatch(/파일을 끌어다 놓거나|자료 올리기|유료 모델|원본 받기|공유\s파일/);
  });

  it("gives 집행부 files, uploads, info, the paid fallback and term rules, no admin", () => {
    const all = text("staff");
    expect(all).toMatch(/파일을 끌어다 놓거나/);
    expect(all).toMatch(/파일을\s업로드하시겠습니까\?/);
    expect(all).toMatch(/올린 자료를 지울 수 없습니다/);
    // Originals and 공유 파일 (ADR-042, 운하 2026-12-25). The shelf is named now that 관리 can pick
    // files; 집행부 never read about the picker or the record.
    // 원본과 공유 파일 (ADR-042, 운하 2026-12-25). 관리에서 고를 수 있게 되어 칸을 적는다. 집행부는
    // 고르는 화면이나 기록 이야기를 읽지 않는다.
    expect(all).toMatch(/원본 받기: .*원본을 내려받습니다/);
    expect(all).toMatch(/공유 파일: 운영자와 회장이 골라 둔 파일이 있으면/);
    expect(all).toMatch(/예산·회계 파일: 기획부와 총무부는/);
    expect(all).not.toMatch(/서버 폴더에서 파일을 골라|내려받기 기록/);
    expect(all).toMatch(/유료 모델\(Claude\)/);
    expect(all).toMatch(/임기가 끝나면 일반 부원/);
    expect(all).toMatch(/연혁은 화면에서 고칠 수 없습니다/);
    expect(topicsFor(guideCards("staff"))).not.toContain("admin");
  });

  it("adds admin work for the president, and 대화·시스템 for the owner only", () => {
    expect(topicsFor(guideCards("president"))).toContain("admin");
    expect(text("president")).toMatch(/통과번호:/);
    // Both admins pick shared files and read the download record (ADR-042, 운하 2026-12-25).
    // 두 관리자 모두 공유 파일을 고르고 내려받기 기록을 본다 (ADR-042, 운하 2026-12-25).
    expect(text("president")).toMatch(/공유 파일: 서버 폴더에서 파일을 골라/);
    expect(text("president")).toMatch(/내려받기 기록: 누가 어떤 파일을 언제/);
    expect(text("president")).not.toMatch(/시스템:|대화: 내 대화를 뺀/);
    expect(text("owner")).toMatch(/시스템:/);
    expect(text("owner")).toMatch(/대화: 내 대화를 뺀 모든 사람의 대화/);
    expect(topicsFor(guideCards(null))).not.toContain("admin");
  });

  it("shows the 활동 기록 section to every role, after 연혁 and 명예의 전당", () => {
    for (const role of ["member", "staff", "president", "owner", null] as const) {
      const ids = guideCards(role).map((card) => card.id);
      expect(ids.indexOf("activities")).toBe(ids.indexOf("hall") + 1);
    }
  });

  it("explains 회의록 to 집행부 only, and only while the page is on (ADR-048)", () => {
    const ids = (...args: Parameters<typeof guideCards>) => guideCards(...args).map((card) => card.id);
    for (const role of ["staff", "president", "owner"] as const) {
      expect(ids(role, true)).toContain("minutes");
      expect(ids(role)).not.toContain("minutes");
    }
    expect(ids("member", true)).not.toContain("minutes");
  });

  it("keeps the quoted upload prompt in one piece", () => {
    expect(text("staff")).toContain("'파일을\u00a0업로드하시겠습니까?'");
  });

  it("puts every role in exactly one comparison column", () => {
    for (const role of ["member", "staff", "president", "owner"] as const) {
      expect(ROLE_COLUMNS.filter((column) => column.roles.includes(role))).toHaveLength(1);
    }
  });
});

describe("질문하기 sub-labels (improve.md, 2026-12-15)", () => {
  it("labels every 질문하기 tip, with 사진 첨부 for members", () => {
    for (const role of ["member", "staff", "owner", null] as const) {
      const ask = guideCards(role).find((card) => card.id === "ask");
      expect(ask?.points.every((point) => ask.labels?.[point])).toBe(true);
    }
    const member = guideCards("member").find((card) => card.id === "ask");
    expect(Object.values(member?.labels ?? {})).toContain("사진 첨부");
  });

  it("finds a tip by its sub-label", () => {
    const [ask] = searchCards(guideCards("staff"), "지난 대화 관리");
    expect(ask.points).toEqual([expect.stringMatching(/지난 대화를 다시 열거나/)]);
  });
});

describe("searchCards", () => {
  const cards = guideCards("staff");

  it("ignores spaces and keeps only the matching lines", () => {
    const found = searchCards(cards, "자 정");
    expect(found.map((card) => card.id)).toEqual(["ask"]);
    expect(found[0].points).toEqual([]);
    expect(found[0].callouts.map((c) => c.text)).toEqual([expect.stringMatching(/자정/)]);
    expect(found[0].demo).toBeUndefined();
    expect(found[0].clips).toBeUndefined();
  });

  it("keeps the clips only when the card's title matches", () => {
    expect(searchCards(cards, "질문하기")[0].clips).toHaveLength(2);
    expect(searchCards(cards, "지난 대화")[0].clips).toBeUndefined();
  });

  it("keeps a whole card when its title matches", () => {
    const [card] = searchCards(cards, "정보");
    expect(searchCards(cards, "내 정보").find((c) => c.id === "account")?.points).toHaveLength(5);
    expect(card).toBeDefined();
  });

  it("returns everything for an empty query and nothing for a miss", () => {
    expect(searchCards(cards, "  ")).toBe(cards);
    expect(searchCards(cards, "없는기능")).toEqual([]);
  });
});

describe("guide clips (운하 2026-12-24)", () => {
  it("puts the phone clips on 질문하기 and 찻장 for every role", () => {
    for (const role of ["member", "staff", "president", "owner", null] as const) {
      const cards = guideCards(role);
      const files = (id: string) => cards.find((card) => card.id === id)?.clips?.map((clip) => clip.file);
      expect(files("ask")).toEqual(["ask-and-sources", "export-chat"]);
      expect(files("pantry")).toEqual(["pantry-search"]);
      expect(cards.filter((card) => card.clips).map((card) => card.id)).toEqual(["ask", "pantry"]);
    }
  });

  it("ships every clip's video, poster, thumbnail and captions", () => {
    for (const clip of guideCards("owner").flatMap((card) => card.clips ?? [])) {
      for (const suffix of [".mp4", "-poster.jpg", "-thumb.jpg", ".vtt"]) {
        const file = join(process.cwd(), "public/media/guide", clip.file + suffix);
        expect(existsSync(file), file).toBe(true);
      }
    }
  });

  it("mentions the export that the export clip shows, without naming one format", () => {
    for (const role of ["member", "staff"] as const) {
      expect(text(role)).toMatch(/이름을 바꾸거나, 파일로 내보내거나, 지울 수 있습니다/);
    }
  });

  it("tells everyone that an answer can be asked for as a file", () => {
    for (const role of ["member", "staff", "owner"] as const) {
      expect(text(role)).toMatch(/Word나 PDF 파일로 만들어 달라고 하면 파일로 받을 수 있습니다/);
    }
  });
});
