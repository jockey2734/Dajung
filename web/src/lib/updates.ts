import { canAccessAdmin } from "@/lib/admin-access";
import { isExecutive } from "@/lib/roles";
import type { Role } from "@/types/admin";

// The 다정 AI service history: every release from the first answers to now (운하 brief,
// 2026-12-18). Pure data so 이용 안내 shows the newest few, /guide/updates shows all, and
// tests can check the version rules. Newest release first.
// 다정 AI 서비스 기록: 첫 답부터 지금까지의 모든 버전 (운하 브리프, 2026-12-18). 이용 안내는
// 최신 몇 개, /guide/updates는 전부를 보이고, 테스트가 버전 규칙을 확인하도록 순수 데이터로 둔다.
// 최신 버전이 먼저.
//
// Version rule (운하 2026-12-18, one version per day since 2026-12-22):
// - One Korean (KST) day = at most one version. Every deploy that day adds to or edits
//   that day's release; a later deploy the same day never opens a new version.
// - major = MVP stage: 0 = before the public launch, 1 = MVP1 (launched 2026-12-09),
//   2 = MVP2 budget AI, 3 = MVP3.
// - minor goes up when the day brings anything new (a page or a feature); patch goes up
//   when the day only improves or fixes. If something new lands later that day, the day's
//   patch version becomes the next minor.
// - A day with nothing a user would notice gets no release.
// 버전 규칙 (운하 2026-12-18, 2026-12-22부터 하루 한 버전):
// - 한국 날짜 하루 = 버전 하나까지. 그날의 배포는 모두 그날 버전에 더하거나 고친다. 같은 날
//   뒤 배포가 새 버전을 열지 않는다.
// - 앞 = MVP 단계: 0 = 공개 출시 전, 1 = MVP1 (2026-12-09 출시), 2 = MVP2 예산 AI, 3 = MVP3.
// - 가운데는 그날 새것(페이지·기능)이 있으면 오르고, 끝은 다듬기·고침만 있으면 오른다. 같은 날
//   뒤에 새것이 들어오면 그날의 끝 번호 버전을 다음 가운데 번호로 바꾼다.
// - 쓰는 사람이 알아챌 변화가 없는 날은 버전을 만들지 않는다.
//
// Copy rules (운하 2026-12-22): write what the user gets, not how the code changed.
// - Write the end state once: a change tuned several times is one line, and a change
//   that was rolled back never appears.
// - Title: a short noun phrase for the day's biggest change. Item: one friendly 해요체
//   sentence from the user's side; keep a release to a handful of lines.
// - No internal words (지침, 안내 문구, 프롬프트, 라우트, 색인, …), no people's names, no limit
//   numbers (they live in api config and would go stale), no hidden surprises spoiled.
// 문구 규칙 (운하 2026-12-22): 코드가 어떻게 바뀌었는지가 아니라 쓰는 사람이 얻는 것을 쓴다.
// - 끝난 모습을 한 번만 쓴다: 여러 번 손본 변화는 한 줄로, 되돌린 변화는 쓰지 않는다.
// - 제목은 그날 가장 큰 변화를 짧은 명사구로. 항목은 쓰는 사람 쪽에서 본 친근한 해요체 한 문장,
//   버전 하나에 몇 줄 안쪽으로.
// - 내부 말(지침, 안내 문구, 프롬프트, 라우트, 색인 …), 사람 이름, 한도 숫자(api 설정에 있어
//   낡는다)는 쓰지 않고, 숨은 재미는 미리 밝히지 않는다.

export type UpdateKind = "new" | "better" | "fix";

// Who may read an item: everyone, 집행부 and up, the admin page (owner, president), owner.
// 누가 읽을 수 있는가: 모두, 집행부 이상, 관리자 페이지(운영자·회장), 운영자.
export type UpdateAudience = "all" | "staff" | "admin" | "owner";

export interface UpdateItem {
  kind: UpdateKind;
  text: string;
  audience?: UpdateAudience;
}

export interface Release {
  version: string;
  // Korean date, YYYY-MM-DD.
  // 한국 날짜, YYYY-MM-DD.
  date: string;
  title: string;
  items: UpdateItem[];
}

export const LAUNCH_VERSION = "1.0";

export const KIND_LABELS: Record<UpdateKind, string> = {
  new: "새 기능",
  better: "개선",
  fix: "고침",
};

export const RELEASES: Release[] = [
  {
    // Set the date to the Korean day this goes live.
    // 날짜는 라이브에 올리는 한국 날짜로 맞춘다.
    version: "1.12",
    date: "2027-01-02",
    title: "웹 검색",
    items: [
      {
        kind: "new",
        text: "인터넷에서 찾아야 하는 질문은 웹에서 찾아 출처와 함께 답해요.",
      },
      {
        kind: "better",
        text: "채팅 답의 근거에서 자료 위치를 3쪽, 슬라이드 2처럼 읽기 쉽게 보여 줘요.",
      },
      {
        kind: "better",
        text: "인사나 가벼운 말에는 자료를 찾지 않고 바로 짧게 답해요.",
      },
      {
        kind: "better",
        audience: "owner",
        text: "관리자 대화 탭에서 내 대화는 빼고 다른 사람의 대화만 보여 줘요.",
      },
    ],
  },
  {
    version: "1.11",
    date: "2027-01-01",
    title: "메시지 골라 내보내기",
    items: [
      {
        kind: "new",
        text: "대화 목록의 메뉴에서 내보내기를 누르면 대화 전체를 담을지, 필요한 메시지만 골라 담을지 정할 수 있어요.",
      },
      {
        kind: "new",
        text: "내보낼 때 Word나 PDF 파일도 고를 수 있어요.",
      },
      {
        kind: "new",
        text: "답을 Word나 PDF 파일로 만들어 달라고 하면 파일로 받을 수 있어요. 고쳐 달라고 하면 다시 만들어 줘요.",
      },
      {
        kind: "new",
        text: "채팅 답의 근거 카드에서 자료 원본을 바로 내려받을 수 있어요.",
        audience: "staff",
      },
      {
        kind: "new",
        text: "공유 파일의 그림을 누르면 크게 보고 내려받을 수 있어요.",
        audience: "staff",
      },
      {
        kind: "new",
        text: "채팅 답의 근거에 공유 파일이 적혀 있으면 답 아래에서 바로 내려받을 수 있어요.",
        audience: "staff",
      },
      {
        kind: "new",
        text: "기획부와 총무부는 자료에서 영수증과 장부를 내려받을 수 있어요. 명단에 계정이 연결되어 있어야 보여요.",
        audience: "staff",
      },
      {
        kind: "better",
        text: "공유할 파일을 고를 때 그림을 작게 보여 줘요. 개인정보가 든 파일은 이제 회장만 공유할 수 있어요.",
        audience: "admin",
      },
      {
        kind: "better",
        text: "자료에서 파일을 열면 문서 전체를 요약한 설명과 부분마다 무엇이 담겼는지가 보이고, 표와 굵은 글씨도 원래 모양대로 보여요.",
        audience: "staff",
      },
      {
        kind: "fix",
        text: "대화를 보던 중에도 이용 안내의 튜토리얼 다시 보기를 누르면 새 채팅에서 바로 열려요.",
      },
    ],
  },
  {
    version: "1.10.1",
    date: "2026-12-30",
    title: "새 AI 모델 Gemma 4",
    items: [
      {
        kind: "better",
        text: "답을 쓰는 AI 모델을 qwen3.5:9b에서 Gemma 4 26B-A4B로 바꿨어요. 자료와 다르게 답하는 일이 줄고, 대신 답이 나오기까지 조금 더 걸려요.",
      },
      {
        kind: "better",
        text: "정확한 모델 이름은 예전이 qwen3.5-9b Q4_K_M, 지금이 gemma-4-26B-A4B-it-qat UD-Q4_K_XL이에요. 둘 다 우리 서버에서 돌아가도록 4비트로 양자화한(크기를 줄인) 모델이에요.",
      },
    ],
  },
  {
    // Was 1.9.2 (the signboard alone); the download feature made the day a minor (rule above).
    // 원래 1.9.2(현판만)였다. 내려받기 기능이 들어와 그날 버전이 가운데 번호로 올랐다 (위 규칙).
    version: "1.10",
    date: "2026-12-25",
    title: "자료 원본과 공유 파일 내려받기",
    items: [
      {
        kind: "new",
        text: "자료에서 파일을 누르면 원본을 바로 내려받을 수 있어요.",
        audience: "staff",
      },
      {
        kind: "new",
        text: "운영자와 회장이 파일을 골라 두면 자료 맨 위 '공유 파일'에서 바로 내려받을 수 있어요.",
        audience: "staff",
      },
      {
        kind: "new",
        text: "관리에서 집행부와 나눌 파일을 서버 폴더에서 고르고, 누가 어떤 파일을 언제 내려받았는지 볼 수 있어요.",
        audience: "admin",
      },
      {
        kind: "better",
        text: "로그인과 가입 화면에 '차 마시며 쉬어 가는 정자'라는 뜻의 茶亭(다정) 현판이 걸리고, 넓은 화면에서는 옅은 기와지붕까지 더해 작은 정자처럼 보여요.",
      },
      {
        kind: "better",
        text: "개인정보 안내에 자료를 내려받은 기록을 누가 보는지 더했어요. 다음에 열 때 한 번 더 읽고 동의해 주세요.",
      },
      {
        kind: "fix",
        text: "아침 일찍 대화를 내보내도 파일 이름과 내보낸 날이 전날로 찍히지 않아요.",
      },
    ],
  },
  {
    version: "1.9.1",
    date: "2026-12-24",
    title: "이용 안내 영상과 굵은 글씨",
    items: [
      {
        kind: "better",
        text: "이용 안내의 질문하기와 찻장에 휴대폰 화면 영상이 생겼어요. 질문하고 근거 보기, 대화 내보내기, 찻장에서 차 찾기를 눌러서 볼 수 있어요.",
      },
      {
        kind: "fix",
        text: "답변에서 굵게 쓴 말 바로 뒤에 '를'·'는' 같은 조사가 와도 별표 없이 굵은 글씨로 잘 보여요.",
      },
      {
        kind: "fix",
        text: "휴대폰에서도 근거 카드의 \"안 맞아요\"가 제대로 눌리고, 누른 뒤에도 카드와 화면이 그 자리에 그대로 있어요.",
      },
    ],
  },
  {
    version: "1.9",
    date: "2026-12-23",
    title: "하루 한 번 첫 화면",
    items: [
      {
        kind: "new",
        text: "그날 처음 다정 AI를 열면 찻자리 첫 화면이 한 번 나와요. 방 타일을 누르면 바로 그 방으로 가요.",
      },
      {
        kind: "new",
        text: "처음 쓰는 기기에서 다정 AI를 열면 마스코트가 화면을 짧게 안내해요. 언제든 건너뛸 수 있고, 이용 안내에서 다시 볼 수 있어요.",
      },
      {
        kind: "new",
        text: "정보 페이지의 수정 기록에서 필요 없는 지난 판을 지울 수 있어요.",
        audience: "admin",
      },
      {
        kind: "better",
        text: "넓은 화면의 로그인 화면 뒤에 한옥 기둥의 주련처럼 茶正·多情 글씨와 찻잎이 은은하게 깔려요. 마우스를 움직이면 살짝 깊이가 느껴져요.",
      },
      {
        kind: "better",
        text: "새 채팅 화면의 마스코트가 첫 화면과 같은 금테 메달로 바뀌었어요. 마우스로 새 채팅을 열면 메달 뒤로 찻물 물결이 한 번 퍼져요.",
      },
      {
        kind: "fix",
        text: "회비 환불을 물으면 옛 회칙의 조건을 섞지 않고 지금 기준으로 답해요.",
        audience: "staff",
      },
      {
        kind: "fix",
        text: "아이폰에서 화면 가장자리와 튜토리얼이 조금 잘려 보이거나, 입력 칸을 누르면 화면이 확대되던 것을 고쳤어요. 옆으로 넘기는 줄은 끝이 흐려져 더 있다는 걸 알려 줘요.",
      },
    ],
  },
  {
    version: "1.8.1",
    date: "2026-12-22",
    title: "새로 맡은 일 안내",
    items: [
      {
        kind: "fix",
        text: "새로 맡은 운영진이 '뭐부터 해야 해?'처럼 물어도 할 일 안내로 답해요.",
        audience: "staff",
      },
    ],
  },
  {
    version: "1.8",
    date: "2026-12-21",
    title: "운영진 명단이 답에",
    items: [
      { kind: "new", text: "관리자 명단에 운영진을 등록하면 운영진을 묻는 답에 그 명단이 바로 쓰여요.", audience: "staff" },
      { kind: "better", text: "운영진을 물으면 등록된 명단을 회장단부터 부서 순서대로 표로 보여 줘요. 아직 시작하지 않은 학기도 등록된 만큼 답해요.", audience: "staff" },
      { kind: "better", text: "사람·직책·연락처·장소처럼 바뀔 수 있는 사실은 언제 자료인지 밝히고, 지금과 다를 수 있으면 확인을 권해요." },
      { kind: "fix", text: "답 속의 표가 표 모양으로 보여요." },
      { kind: "fix", text: "‘지금’은 오늘 날짜를 기준으로 말하고, 숫자와 단위를 붙여 써요." },
    ],
  },
  {
    version: "1.7",
    date: "2026-12-19",
    title: "빠른 이동과 찻장 변경 기록",
    items: [
      { kind: "new", text: "Ctrl+K나 휴대폰 윗줄의 검색 버튼으로 페이지, 내 대화, 찻장, 활동 기록에 바로 갈 수 있어요." },
      { kind: "new", text: "찻장 항목 편집 창에서 언제, 누가, 무엇을 바꿨는지 변경 기록을 볼 수 있어요.", audience: "staff" },
      { kind: "new", text: "답의 근거 카드에서 \"안 맞아요\"를 누르면 그 근거에만 표시돼요. 다시 누르면 취소돼요." },
      { kind: "new", text: "표시한 근거는 피드백 탭의 '근거 신고'에 자료별로 모여요.", audience: "owner" },
      { kind: "new", text: "답 아래에 이어서 물어볼 만한 질문이 떠요. 누르면 입력창에 채워지고, 보내기는 직접 눌러요." },
      { kind: "new", text: "내 정보에서 대화를 골라 Markdown 파일로 내보낼 수 있어요. 대화 메뉴에서 한 대화만 내보낼 수도 있어요." },
      { kind: "better", text: "자료에 없는 규칙이나 기준(\"동아리 규약상\" 같은 말)을 답의 근거로 대지 않아요." },
      { kind: "better", text: "관련 자료를 찾지 못하면 어디에 물어보면 되는지 함께 알려 줘요." },
      { kind: "better", text: "이모지와 글자 기호 대신 아이콘을 써요." },
      { kind: "fix", text: "어두운 화면에서는 휴대폰 주소창도 어두운 색이에요." },
      { kind: "fix", text: "웹 검색이 꺼져 있을 때 출처나 최신 소식을 물으면, 지어내지 않고 확인할 수 없다고 알려 줘요." },
    ],
  },
  {
    version: "1.6",
    date: "2026-12-18",
    title: "업데이트 기록과 판 비교",
    items: [
      { kind: "new", text: "이용 안내 맨 위에서 최근 바뀐 것을, 업데이트 기록에서 지금까지의 모든 버전을 볼 수 있어요." },
      { kind: "new", text: "정보와 정리 노트의 수정 기록에서 판을 열면 바로 앞 판과 비교해 바뀐 줄을 보여 줘요.", audience: "staff" },
      { kind: "better", text: "앞 대화에 이어 묻는 질문을 더 잘 알아들어요. “두 번째 거”처럼 목록에서 골라 물어도 돼요." },
      { kind: "better", text: "창립이나 이름 뜻처럼 동아리 자체를 물으면 동아리 기본 정보를 근거로 답해요." },
      { kind: "better", text: "“차가 처음인데 뭐부터 마셔 볼까?”처럼 물었는데 맞는 자료가 없으면 취향을 먼저 되물어요." },
      { kind: "better", text: "회의록을 콕 집어 물으면 볼 수 있는 회의록을 먼저, 빠짐없이 찾아봐요.", audience: "admin" },
    ],
  },
  {
    version: "1.5.1",
    date: "2026-12-17",
    title: "답 다듬기",
    items: [
      { kind: "better", text: "물어본 기간에 맞는 자료로만 답해요." },
      { kind: "better", text: "차의 건강 효능은 단정하지 않아요." },
      { kind: "better", text: "자료에서 답을 못 찾았을 때, 무엇을 고르라는 질문이면 무엇을 고를지 다시 물어요." },
    ],
  },
  {
    version: "1.5",
    date: "2026-12-16",
    title: "다크 모드 ‘저녁 찻집’",
    items: [
      { kind: "new", text: "오른쪽 위 달·해 버튼으로 어두운 화면과 밝은 화면을 바꿀 수 있어요. 고른 적이 없으면 기기 설정을 따라요." },
      { kind: "new", text: "찻장 항목에 용기 모양(스킨)을 고를 수 있고, 운남 보이차 병차는 남은 양에 따라 모습이 바뀌어요." },
      { kind: "better", text: "이용 안내가 목차가 붙은 한 단 안내서로 바뀌었어요." },
      { kind: "better", text: "활동 기록이 종이 일지처럼 바뀌었어요." },
      { kind: "better", text: "활동 기록 작성 창이 더 빠르고 깔끔해졌어요.", audience: "staff" },
      { kind: "better", text: "차·커피·도구 정리 자료는 이제 운영자만 고치고, 집행부는 읽기만 해요.", audience: "staff" },
    ],
  },
  {
    version: "1.4",
    date: "2026-12-15",
    title: "활동 기록과 나무 찻장",
    items: [
      { kind: "new", text: "활동 탭이 생겼어요. 학기별 동아리 활동과 그날 나온 차, 맛·향을 볼 수 있어요. 기록은 집행부가 남겨요." },
      { kind: "new", text: "답마다 복사 버튼이 생겼어요." },
      { kind: "better", text: "찻장이 나무 찻장 선반으로 바뀌었고, 부족한 것만 걸러 볼 수 있어요." },
      { kind: "better", text: "답이 상자 없이 읽기 편해졌고, 근거가 답 아래 칩으로 모였어요." },
      { kind: "better", text: "개인정보 동의 화면을 한눈에 읽히게 다시 만들었어요." },
      { kind: "better", text: "올린 자료 속 학번·전화번호·계좌번호는 가려서 저장해요.", audience: "staff" },
      { kind: "better", text: "자료·정보 화면을 한 장짜리로 정리했어요.", audience: "staff" },
      { kind: "better", text: "내 정보 화면을 한 장짜리로 정리했어요." },
    ],
  },
  {
    version: "1.3",
    date: "2026-12-13",
    title: "화면 전체 다듬기",
    items: [
      { kind: "new", text: "대화 목록에서 제목으로 지난 대화를 찾을 수 있어요." },
      { kind: "new", text: "찻장에서 남은 양을 바로 고치고, 다 마신 것은 ‘다 마심’으로 표시할 수 있어요." },
      { kind: "new", text: "자료 목록에서 파일을 누르면 내용을 미리 볼 수 있어요. 종류·연도로 거를 수 있어요.", audience: "staff" },
      { kind: "better", text: "근거 번호에 마우스를 올리면 답에 쓰인 문장 근처를 보여 줘요." },
      { kind: "better", text: "로그인과 가입이 한 카드에 모였어요." },
      { kind: "better", text: "명예의 전당 카드에 도장 모양 이니셜이 생겼어요." },
      { kind: "better", text: "관리자 페이지 탭과 표를 정리했어요.", audience: "admin" },
      { kind: "new", text: "시스템 탭에서 서비스 상태를 볼 수 있어요.", audience: "owner" },
    ],
  },
  {
    version: "1.2",
    date: "2026-12-12",
    title: "연혁과 명예의 전당",
    items: [
      { kind: "new", text: "연혁 페이지에서 창립부터 지금까지 다정이 걸어온 길을 볼 수 있어요." },
      { kind: "new", text: "명예의 전당이 생겼어요. 본인 동의를 받은 사람만 올라가요." },
      { kind: "better", text: "일반 부원도 창립 같은 동아리 기본 정보를 물어볼 수 있어요." },
      { kind: "better", text: "차 이름의 한자가 깨지지 않게 글꼴을 더했어요." },
    ],
  },
  {
    version: "1.1",
    date: "2026-12-10",
    title: "사진 질문과 모두의 찻장",
    items: [
      { kind: "new", text: "차 봉지·병 라벨 사진을 올리면 사진 속 글자(한자 포함)를 읽어 함께 답해요." },
      { kind: "new", text: "일반 부원도 찻장을 볼 수 있어요." },
      { kind: "new", text: "싫어요를 누를 때 이유를 남길 수 있어요." },
      { kind: "new", text: "집행부가 자료를 직접 올릴 수 있어요.", audience: "staff" },
      { kind: "new", text: "일반 부원에게 찻장 편집을 허락할 수 있어요.", audience: "admin" },
      { kind: "new", text: "피드백 탭과 대화 탭이 생겼어요.", audience: "owner" },
      { kind: "better", text: "찻장·정보·관리자 화면이 휴대폰에 맞게 바뀌었고, 근거 번호를 눌러 볼 수 있어요." },
    ],
  },
  {
    version: "1.0",
    date: "2026-12-09",
    title: "공개 출시",
    items: [
      { kind: "new", text: "다정 AI를 부원 모두에게 열었어요." },
      { kind: "new", text: "휴대폰에서는 아래 탭 막대로 페이지를 옮겨 다녀요." },
      { kind: "new", text: "가입할 때 개인정보 안내를 읽고 동의해요." },
      { kind: "new", text: "정보 페이지에서 회비·쓰는 플랫폼 같은 지금 기준의 동아리 정보를 고칠 수 있어요.", audience: "staff" },
      { kind: "new", text: "자료 페이지에서 정리 자료를 직접 고칠 수 있어요.", audience: "staff" },
      { kind: "better", text: "새 글꼴과 페이지마다 다른 색을 입혔고, 지난 대화는 날짜별 책장에 꽂혀요." },
      { kind: "better", text: "인사말에는 자료를 찾지 않고 바로 답해요." },
    ],
  },
  {
    version: "0.10",
    date: "2026-12-08",
    title: "일반 부원 계정과 이용 안내",
    items: [
      { kind: "new", text: "일반 부원 계정이 생겼어요. 차·커피·도구 정리 자료로 답해요." },
      { kind: "new", text: "이용 안내 페이지와 문의처가 생겼어요." },
      { kind: "better", text: "실패한 답은 질문 횟수에 세지 않아요." },
      { kind: "new", text: "로컬 모델이 연달아 실패하면 잠시 유료 모델(Claude)이 대신 답하고, 답에 표시가 붙어요.", audience: "staff" },
      { kind: "new", text: "질문 한도 탭에서 계정별 오늘 질문 수를 보고 조정할 수 있어요.", audience: "admin" },
      { kind: "new", text: "매일 백업하고, 백업 상태를 볼 수 있어요.", audience: "owner" },
    ],
  },
  {
    version: "0.9",
    date: "2026-12-07",
    title: "더 똑똑한 답과 내 정보",
    items: [
      { kind: "new", text: "내 정보에서 별명·비밀번호와 다정 AI의 메모리를 관리할 수 있어요." },
      { kind: "better", text: "가장 최근 자료로 답하고, 예전 값은 지난 기록으로 알려 줘요." },
      { kind: "better", text: "앞 질문에 이어 묻는 말을 알아들어요." },
      { kind: "better", text: "“저녁 6시”와 “18시”를 같은 시간으로 찾아요." },
      { kind: "new", text: "“어떤 자료가 있어?”라고 물으면 자료 목록으로 답해요.", audience: "staff" },
    ],
  },
  {
    version: "0.8",
    date: "2026-12-05",
    title: "로컬 모델로 답하기",
    items: [
      { kind: "new", text: "답을 동아리 서버의 로컬 모델이 써요. 이때부터 웹 검색 제안은 쉬고 있어요." },
      { kind: "new", text: "답을 기다리는 동안 진행 단계와 차 상식 카드를 보여 줘요." },
      { kind: "better", text: "새로고침하거나 다른 대화로 옮겨도 쓰던 답이 끊기지 않아요." },
      { kind: "new", text: "대화 목록에서 대화 이름을 바꿀 수 있어요." },
      { kind: "new", text: "찻장 항목에 봉지·통 수와 무게를 적을 수 있어요." },
    ],
  },
  {
    version: "0.7",
    date: "2026-12-02",
    title: "스캔 PDF 읽기",
    items: [
      { kind: "new", text: "글자가 없는 스캔 PDF도 읽어서 자료로 써요." },
      { kind: "better", text: "질문 분류를 동아리 서버의 로컬 모델이 해요." },
      { kind: "better", text: "차나 용어를 다른 이름으로 물어도 찾아 줘요." },
    ],
  },
  {
    version: "0.6",
    date: "2026-11-02",
    title: "PDF를 더 정확하게",
    items: [
      { kind: "better", text: "PDF 자료의 글과 표를 더 정확하게 읽어요." },
      { kind: "better", text: "자료 조각마다 문서의 목적을 붙여서 검색이 더 정확해졌어요." },
    ],
  },
  {
    version: "0.5",
    date: "2026-09-14",
    title: "날짜와 환율",
    items: [
      { kind: "new", text: "대화 메시지에 보낸 시간이 보여요." },
      { kind: "better", text: "오늘 날짜를 알고 답하고, 환율이 필요한 질문에는 그날 환율을 참고해요." },
    ],
  },
  {
    version: "0.4",
    date: "2026-07-18",
    title: "웹 검색 제안",
    items: [{ kind: "new", text: "자료에 답이 없으면 웹에서 찾아볼지 묻고, 웹 출처를 함께 보여 줬어요." }],
  },
  {
    version: "0.3",
    date: "2026-07-13",
    title: "관리자 페이지",
    items: [
      { kind: "new", text: "계정·회장 권한 이양·통과번호·학기별 명단·문서를 관리하는 관리자 페이지가 생겼어요.", audience: "admin" },
      { kind: "new", text: "통과번호로 가입해요." },
    ],
  },
  {
    version: "0.2",
    date: "2026-07-09",
    title: "웹 화면 첫 판",
    items: [
      { kind: "new", text: "채팅 화면이 생겼어요. 답이 쓰이는 대로 보이고, 지난 대화가 목록에 남아요." },
      { kind: "new", text: "찻장 화면과 자료 목록이 생겼어요." },
      { kind: "new", text: "휴대폰 홈 화면에 앱처럼 추가할 수 있어요." },
      { kind: "new", text: "답에 좋아요·싫어요를 누를 수 있어요." },
    ],
  },
  {
    version: "0.1",
    date: "2026-07-07",
    title: "첫 답",
    items: [
      { kind: "new", text: "동아리 자료를 찾아 근거 번호와 함께 답하는 다정 AI의 첫 판이에요." },
      { kind: "new", text: "권한 밖 자료는 찾는 단계에서부터 빼고 답해요." },
    ],
  },
];

// null = /auth/me failed: like the guide, show the 집행부 view but never the admin part.
// null = /auth/me 실패: 이용 안내처럼 집행부 보기로, 관리 부분은 보이지 않는다.
export function canSee(audience: UpdateAudience = "all", role: Role | null): boolean {
  switch (audience) {
    case "all":
      return true;
    case "staff":
      return role === null || isExecutive(role);
    case "admin":
      return role !== null && canAccessAdmin(role);
    case "owner":
      return role === "owner";
  }
}

export function visibleItems(release: Release, role: Role | null): UpdateItem[] {
  return release.items.filter((item) => canSee(item.audience, role));
}

export function isLaunched(release: Release): boolean {
  return majorOf(release.version) >= 1;
}

function majorOf(version: string): number {
  return Number(version.split(".")[0]);
}

export const CURRENT_RELEASE: Release = RELEASES[0];

// The newest releases that have something this role can read, for 이용 안내.
// 이용 안내용: 이 역할이 읽을 것이 있는 최신 버전들.
export function latestReleases(role: Role | null, count = 3): Release[] {
  return RELEASES.filter((release) => visibleItems(release, role).length > 0).slice(0, count);
}

// "2026-12-16" -> "2026.12.16"
export function formatReleaseDate(date: string): string {
  return date.replaceAll("-", ".");
}

// Compare two versions: negative when a < b.
// 두 버전 비교: a < b면 음수.
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
