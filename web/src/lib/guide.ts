import { canAccessAdmin } from "@/lib/admin-access";
import { isExecutive } from "@/lib/roles";
import type { Role } from "@/types/admin";

// What the 이용 안내 page says, per role (ADR-034; one-column handbook 2026-12-16).
// Pure data so the search box can filter it, the contents list it, and tests read it.
// Limits are never written as numbers — they live in api config and would go
// stale; the composer shows them.
// 이용 안내 페이지 내용, 역할별 (ADR-034, 한 단 안내서 2026-12-16). 검색창이 거르고
// 목차가 나열하고 테스트가 읽도록 순수 데이터로 둔다. 한도 숫자는 쓰지 않는다 — api 설정에 있어
// 바뀌면 낡는다. 남은 횟수는 입력창 아래에 보인다.

export type GuideTopic = "ask" | "pantry" | "history" | "account" | "admin";

export interface GuideCallout {
  tone: "info" | "caution";
  text: string;
}

// A short silent phone clip of the real app, served from public/media/guide as
// <file>.mp4, <file>-poster.jpg, <file>-thumb.jpg and <file>.vtt (Korean captions).
// Recorded with a test account; the counter under the composer is removed because
// limits differ by role and would go stale (운하 2026-12-24).
// 실제 앱을 찍은 짧은 무음 휴대폰 영상. public/media/guide에 <file>.mp4, <file>-poster.jpg,
// <file>-thumb.jpg, <file>.vtt(한국어 자막)로 둔다. 테스트 계정으로 찍었고, 입력창 아래 남은
// 질문 수는 지웠다 — 한도는 역할마다 다르고 바뀌면 낡는다 (운하 2026-12-24).
export interface GuideClip {
  file: string;
  title: string;
  seconds: number;
}

const ASK_CLIPS: GuideClip[] = [
  { file: "ask-and-sources", title: "질문하고 근거 보기", seconds: 14 },
  { file: "export-chat", title: "대화를 Markdown으로 내보내기", seconds: 6 },
];

const PANTRY_CLIPS: GuideClip[] = [{ file: "pantry-search", title: "찻장에서 차 찾기", seconds: 8 }];

export interface GuideCard {
  id: string;
  topic: GuideTopic;
  title: string;
  lead?: string;
  points: string[];
  // Short bold sub-labels shown above a point, keyed by the point's text, so search
  // can drop points without losing the pairing (운하 improve.md, 2026-12-15).
  // 줄 위에 보이는 짧은 굵은 소제목. 줄 문구를 키로 두어 검색이 줄을 걸러도 짝이
  // 유지된다 (운하 improve.md, 2026-12-15).
  labels?: Record<string, string>;
  callouts: GuideCallout[];
  // The live [1] example inside the 질문하기 card.
  // 질문하기 카드 안의 [1] 예시.
  demo?: "citation";
  clips?: GuideClip[];
}

export interface RoleColumn {
  roles: Role[];
  label: string;
  items: string[];
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "운영자",
  president: "회장",
  staff: "집행부",
  member: "일반 부원",
};

// "역할별 할 수 있는 일", shown to everyone so members know what to ask 집행부.
// 모두에게 보인다 — 부원이 집행부에 무엇을 부탁할지 알 수 있게.
export const ROLE_COLUMNS: RoleColumn[] = [
  {
    roles: ["member"],
    label: "일반 부원",
    items: [
      "차·커피·도구와 동아리 기본 정보 질문",
      "사진 첨부 (라벨·봉지 글자 읽기)",
      "찻장 보기 (허락받으면 편집)",
      "연혁·명예의 전당",
      "활동 기록 보기",
      "내 정보·메모리 관리",
    ],
  },
  {
    roles: ["staff"],
    label: "집행부",
    items: [
      "일반 부원이 하는 모든 것",
      "동아리 규칙·인수인계 질문",
      "파일 첨부",
      "자료 보기·올리기·내려받기",
      "정보 수정, 찻장 편집",
      "활동 기록 쓰기",
    ],
  },
  {
    roles: ["president", "owner"],
    label: "회장·운영자",
    items: [
      "집행부가 하는 모든 것",
      "관리자 페이지: 계정·통과번호·질문 한도·학기별 명단·문서·공유 파일·내려받기 기록",
      "운영자는 대화 기록·시스템 상태도",
    ],
  },
];

export const TOPIC_LABELS: Record<GuideTopic, string> = {
  ask: "질문하기",
  pantry: "찻장·자료·정보",
  history: "연혁·활동",
  account: "내 정보",
  admin: "관리",
};

export function intro(role: Role | null): string {
  return role === "member"
    ? "차·커피·도구에 관한 질문에 동아리 정리 자료를 찾아 답하는 다정 동아리의 도우미입니다."
    : "차 지식·장비 사용법·운영 규칙·인수인계 같은 동아리 자료를 찾아, 근거와 함께 답하는 다정 동아리의 도우미입니다.";
}

// null = /auth/me failed: the 집행부 guide, never the admin part.
// null = /auth/me 실패: 집행부 안내, 관리 부분은 없다.
// minutes: the 회의록 page is switched on for this account (ADR-048).
// minutes: 이 계정에 회의록 페이지가 켜져 있다 (ADR-048).
export function guideCards(role: Role | null, minutes = false): GuideCard[] {
  const member = role === "member";
  const executive = role === null || isExecutive(role);
  const admin = role !== null && canAccessAdmin(role);
  const cards: GuideCard[] = [];

  const quota: GuideCallout = {
    tone: "info",
    text: "오늘 남은 질문 수는 입력창 아래에 보입니다. 한국 시간 자정에 다시 채워지고, 실패한 답은 세지 않습니다.",
  };
  const attach = member
    ? "사진 버튼으로 차 봉지·병 라벨 같은 사진(JPG·PNG, 한 번에 3장)을 올리면, 사진 속 글자(한자 포함)를 읽어 함께 답합니다. 사진을 읽는 데 몇 초 걸립니다."
    : "파일을 끌어다 놓거나 클립 버튼으로 첨부하면, 그 대화의 질문에 함께 참고합니다.";
  // [label, tip]: each 질문하기 tip under a short bold sub-label (운하 improve.md, 2026-12-15).
  // [소제목, 팁]: 질문하기 팁마다 짧은 굵은 소제목 (운하 improve.md, 2026-12-15).
  const tips: [string, string][] = [
    ["구체적으로 질문하기", "질문은 한 번에 하나씩, 구체적으로 쓸수록 답이 정확해집니다."],
    [
      "근거 [1] 확인",
      "답 속 [1] 같은 번호는 근거 자료입니다. 마우스를 올리거나 누르면 어느 자료의 어느 부분인지 보입니다.",
    ],
    // Everyone has web search now (운하 2027-01-02): a question the club material
    // cannot answer gets a web search offer, and one that belongs to the internet is
    // searched on the web right away.
    // 이제 모두가 웹 검색을 쓴다 (운하 2027-01-02): 동아리 자료로 답하지 못한 질문에는 웹
    // 검색을 제안하고, 인터넷에서 찾아야 하는 질문은 바로 웹에서 검색한다.
    [
      "답이 없을 때",
      "자료에서 답을 찾지 못하면 웹에서 찾아볼지 물어봅니다. 동아리 자료가 아니라 인터넷에서 찾아야 하는 질문은 바로 웹에서 찾아 출처와 함께 답합니다.",
    ],
    // The licence of the weather data asks for its source wherever it is used
    // (운하 2027-01-02).
    // 날씨 자료의 이용 조건이 쓰는 곳마다 출처를 밝히는 것이다 (운하 2027-01-02).
    [
      "지금 날씨",
      "위쪽의 기온은 기상청 초단기실황 관측값(성균관대 명륜 부근)이고, 한 시간마다 새 관측값으로 저절로 바뀝니다. 누르면 습도와 바람도 보이고, 날씨를 묻거나 가볍게 마실 것을 물을 때 답에도 씁니다.",
    ],
    [member ? "사진 첨부" : "파일 첨부", attach],
    [
      "파일로 받기",
      "답을 Word나 PDF 파일로 만들어 달라고 하면 파일로 받을 수 있습니다. 같은 대화에서 고쳐 달라고 하면 고친 파일을 다시 만들어 줍니다.",
    ],
    [
      "지난 대화 관리",
      "왼쪽 목록(휴대폰은 ≡ 버튼)에서 지난 대화를 다시 열거나, 이름을 바꾸거나, 파일로 내보내거나, 지울 수 있습니다. 내보낼 때는 대화 전체를 담거나 필요한 메시지만 골라 담을 수 있습니다.",
    ],
  ];
  cards.push({
    id: "ask",
    topic: "ask",
    title: "질문하기",
    points: tips.map(([, tip]) => tip),
    labels: Object.fromEntries(tips.map(([label, tip]) => [tip, label])),
    callouts: member
      ? [
          {
            tone: "caution",
            text: "일반 부원 계정은 차·커피·도구 정리 자료와 동아리 기본 정보(창립·중앙동아리 승격)에서만 답합니다. 동아리 규칙·인수인계·지난 연혁은 집행부에 물어보세요.",
          },
          quota,
        ]
      : [
          quota,
          {
            tone: "info",
            text: "로컬 모델이 연달아 실패하면 잠시 유료 모델(Claude)이 대신 답하고, 답에 표시가 붙습니다.",
          },
        ],
    demo: "citation",
    clips: ASK_CLIPS,
  });

  if (executive) {
    cards.push(
      {
        id: "pantry",
        topic: "pantry",
        title: "찻장",
        points: ["동아리 차 재고(봉지·통 수, 남은 양)를 보고 기록합니다."],
        callouts: [],
        clips: PANTRY_CLIPS,
      },
      {
        id: "info",
        topic: "pantry",
        title: "정보",
        points: [
          "회비·쓰는 플랫폼·집행부 결정 같은 지금 기준의 동아리 정보를 고칩니다. 저장하면 잠시 뒤 답에 반영되고, 고친 기록이 남습니다.",
        ],
        callouts: [],
      },
      {
        id: "files",
        topic: "pantry",
        title: "자료",
        points: [
          "다정 AI가 근거로 쓰는 동아리 자료 목록입니다. 볼 수 있는 자료만 답의 근거가 됩니다.",
          "자료 올리기: 폴더와 파일을 고른 뒤 '파일을\u00a0업로드하시겠습니까?' 창에서 수락하면 올라갑니다.",
          "원본 받기: 파일을 누르면 열리는 창 아래에서 원본을 내려받습니다. 채팅 답의 근거 카드에서도 바로 받을 수 있습니다.",
          "공유 파일: 운영자와 회장이 골라 둔 파일이 있으면 자료 맨 위에 '공유 파일' 칸이 생기고, 누르면 바로 내려받습니다. 그림은 먼저 크게 열립니다. 채팅 답의 근거가 된 정리 자료에 그 파일이 적혀 있으면 답 아래에도 나옵니다.",
          "예산·회계 파일: 기획부와 총무부는 영수증과 장부도 내려받습니다. 명단에 계정이 연결되어 있어야 보입니다.",
        ],
        callouts: [
          {
            tone: "caution",
            text: "집행부는 올린 자료를 지울 수 없습니다. 지워야 하면 운영자나 회장에게 말해 주세요.",
          },
        ],
      },
    );
    if (minutes) {
      cards.push({
        id: "minutes",
        topic: "pantry",
        title: "회의록",
        points: [
          "'회의록' 탭에서 회의 날짜와 종류를 고르면 시작합니다. 적는 대로 저장되고, 고친 기록이 남습니다.",
          "초안 쓰기: 회의 메모를 적고 누르면 다정 AI가 회의내용과 할 일을 정리합니다. 줄 끝의 표시를 누르면 메모의 어느 줄에서 나온 내용인지 보입니다.",
          "확정: 누르면 Word와 PDF로 받을 수 있고, 잠시 뒤 다정 AI의 답에도 나옵니다. 고친 내용은 확정을 다시 눌러야 들어갑니다.",
          "보는 사람: 회의록은 집행부 모두가 봅니다. 회의 메모는 그 학기 명단에 계정이 연결된 집행부와 운영자만 봅니다.",
        ],
        callouts: [
          { tone: "caution", text: "초안에는 틀린 내용이 있을 수 있습니다. 확정하기 전에 읽고 고쳐 주세요." },
        ],
      });
    }
  } else {
    cards.push({
      id: "pantry",
      topic: "pantry",
      title: "찻장",
      points: [
        "동아리방에 남은 차·커피(봉지·통 수, 남은 양)를 볼 수 있습니다.",
        "운영자나 회장이 '찻장 편집'을 허락하면 직접 추가·수정할 수 있습니다.",
      ],
      callouts: [],
      clips: PANTRY_CLIPS,
    });
  }

  cards.push(
    {
      id: "history",
      topic: "history",
      title: "연혁",
      points: [
        "2015년 창립부터 지금까지 다정이 걸어온 길을 봅니다. 위 그래프의 막대(회장 임기)나 점(주요 사건)을 누르면 그해 카드로 이동합니다.",
      ],
      callouts: executive
        ? [
            {
              tone: "caution",
              text: "연혁은 화면에서 고칠 수 없습니다. 빠지거나 틀린 내용은 운영자에게 알려 주세요.",
            },
          ]
        : [],
    },
    {
      id: "hall",
      topic: "history",
      title: "명예의 전당",
      points: [
        "연혁 첫 화면의 버튼으로 들어갑니다. 지금의 다정으로 만든 사람들의 카드를 누르면 이야기와 동료 한마디가 열립니다.",
        "본인 동의를 받은 사람만 올라갑니다.",
      ],
      callouts: [],
    },
    {
      id: "activities",
      topic: "history",
      title: "활동 기록",
      points: [
        "'활동' 탭에서 학기별 동아리 활동과 그날 나온 차, 맛·향, 메모를 봅니다.",
        "활동 기록은 집행부가 남기고, 모두 볼 수 있습니다.",
      ],
      callouts: [],
    },
  );

  const account = [
    "오른쪽 위 이름을 누르면 '내 정보'에서 별명과 비밀번호를 바꿀 수 있습니다.",
    "메모리는 다정 AI가 내 대화에서 기억해 두는 요약입니다. 내 정보에서 고치거나 끌 수 있습니다.",
    // Once-a-day welcome page (운하 brief, 2026-12-23).
    // 하루 한 번 첫 화면 (운하 브리프, 2026-12-23).
    "그날 처음 다정 AI를 열면 첫 화면이 한 번 나옵니다. 방 타일을 누르면 바로 그 방으로 갑니다.",
    // First-use tutorial (운하 brief, 2026-12-23).
    // 첫 사용 튜토리얼 (운하 브리프, 2026-12-23).
    "처음 쓰는 기기에서는 다정 AI 사용법을 짧게 안내합니다. 이 페이지 맨 위의 튜토리얼 다시 보기로 언제든 다시 볼 수 있습니다.",
  ];
  if (role === "staff" || role === null) {
    account.push(
      "집행부 계정은 임기가 끝나면 일반 부원 계정으로 바뀝니다. 학기별 명단에 오르면 임기가 학기 말까지 늘어나고, 예전 대화는 그대로 남습니다.",
    );
  }
  cards.push({ id: "account", topic: "account", title: "내 정보", points: account, callouts: [] });

  if (admin) {
    const points = [
      "권한 이양: 다음 회장을 지정합니다. 넘긴 회장은 7개월 임기의 집행부 계정이 됩니다.",
      "계정: 정보 수정, 임기 수정(집행부만, 표의 날짜를 눌러도 됩니다), 중지, 비밀번호 재설정, 집행부로 지정·일반 부원으로 변경. owner와 회장은 임기가 없습니다.",
      "찻장 편집: 일반 부원 행의 '찻장 편집 허락'을 누르면 그 부원이 찻장을 추가·수정할 수 있습니다. 역할이 바뀌면 다시 꺼집니다.",
      "질문 한도: 계정별 오늘 질문 수를 보고, 한 명 또는 모두의 오늘 횟수를 초기화하고, 계정을 무제한이나 개인 한도로 정합니다. 행사 때는 전체 한도를 잠시 끌 수 있습니다.",
      "통과번호: 집행부용(1–14일)·일반 부원용(1–30일). 만료 전까지 여러 명이 같은 번호로 가입하니 카톡·문자로 받을 사람에게만 보내세요.",
      "학기별 명단: 명단에 오른 집행부는 임기가 학기 말까지 늘어납니다. 기획부·총무부는 명단의 연결 계정을 골라야 예산·회계 파일을 봅니다.",
      "문서: 동아리 자료를 올리거나 지웁니다. 올린 자료는 잠시 뒤 검색에 반영됩니다.",
      "공유 파일: 서버 폴더에서 파일을 골라 집행부 이상과 나눕니다. 그림은 작게 보면서 고릅니다. 개인정보가 든 파일은 회장만 공유할 수 있습니다. 메모를 달 수 있고, 공유를 멈춰도 서버의 파일과 내려받기 기록은 남습니다.",
      "내려받기 기록: 누가 어떤 파일을 언제 내려받았는지 봅니다. 운영자와 회장만 봅니다.",
    ];
    if (role === "owner") {
      points.push(
        "대화: 내 대화를 뺀 모든 사람의 대화를 읽기 전용으로 봅니다. 사람별로 거르고, 본인이 지운 대화도 볼 수 있습니다. 오류 확인·자료 개선에만 쓰세요.",
        "시스템: 백업과 복구 점검 상태를 봅니다.",
      );
    }
    cards.push({
      id: "admin",
      topic: "admin",
      title: "관리",
      lead: "오른쪽 위 방패 버튼의 관리자 페이지에서 합니다.",
      points,
      callouts: [],
    });
  }
  return cards;
}

// "전체" plus the topics that have a card, in a fixed order.
// "전체"와 카드가 있는 주제만, 정해진 순서로.
export function topicsFor(cards: GuideCard[]): (GuideTopic | "all")[] {
  const order: GuideTopic[] = ["ask", "pantry", "history", "account", "admin"];
  const present = new Set(cards.map((card) => card.topic));
  return ["all", ...order.filter((topic) => present.has(topic))];
}

// Spaces and case do not matter: "파일 업로드" finds "파일을 업로드".
// 띄어쓰기·대소문자는 상관없다.
function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "");
}

// Cards that mention the query. A title match keeps the whole card; otherwise
// only the matching lines stay, so the answer is easy to spot.
// 검색어가 들어간 카드. 제목이 맞으면 카드 전체를, 아니면 맞는 줄만 남긴다.
export function searchCards(cards: GuideCard[], query: string): GuideCard[] {
  const q = normalise(query);
  if (!q) return cards;
  const hit = (text: string) => normalise(text).includes(q);
  return cards.flatMap((card) => {
    if (hit(card.title)) return [card];
    // A sub-label match keeps its point too.
    // 소제목이 맞아도 그 줄을 남긴다.
    const points = card.points.filter((point) => hit(point) || hit(card.labels?.[point] ?? ""));
    const callouts = card.callouts.filter((callout) => hit(callout.text));
    const lead = card.lead && hit(card.lead) ? card.lead : undefined;
    if (points.length === 0 && callouts.length === 0 && !lead) return [];
    return [{ ...card, lead, points, callouts, demo: undefined, clips: undefined }];
  });
}
