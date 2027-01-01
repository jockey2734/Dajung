import { kstDate } from "@/lib/export-sessions";
import type { DownloadKind, DownloadLogEntry } from "@/types/admin";

// The file list's 비고 tags in plain Korean for the 공유 파일 picker (ADR-042, 운하 2026-12-25).
// They tell the person picking what the list says; only 회장 may share a personal-data file
// (운하 2027-01-01).
// 공유 파일 고르기 화면에 쓰는 파일 목록 비고 태그의 쉬운 말 (ADR-042, 운하 2026-12-25).
// 파일 목록에 적힌 것을 고르는 사람에게 알려 준다. 개인정보가 든 파일은 회장만 공유한다
// (운하 2027-01-01).
const TAG_LABELS: Record<string, string> = {
  "PII-정제필요": "개인정보 정리 필요",
  "원본hwp-파서미지원": "한글 원본",
  중복사본: "중복 사본",
  hwp변환본: "한글에서 바꾼 본",
  동명이본: "같은 이름 다른 본",
  분류확인필요: "분류 확인 필요",
};

// A tag about indexing only (every picture has it) says nothing about sharing.
// 색인에만 관한 태그(그림마다 붙어 있다)는 공유와 상관없어 숨긴다.
const HIDDEN_TAGS: ReadonlySet<string> = new Set(["이미지-ingest제외"]);

// Personal data is the one tag worth a second look before sharing.
// 공유하기 전에 한 번 더 볼 만한 태그는 개인정보 하나다.
const ATTENTION_TAGS: ReadonlySet<string> = new Set(["PII-정제필요"]);

export interface ShownTag {
  raw: string;
  label: string;
  attention: boolean;
}

export function shownTags(tags: string[]): ShownTag[] {
  return tags
    .filter((tag) => !HIDDEN_TAGS.has(tag))
    .map((raw) => ({ raw, label: TAG_LABELS[raw] ?? raw, attention: ATTENTION_TAGS.has(raw) }));
}

export interface Crumb {
  label: string;
  path: string;
}

// "추가/로고" → 전체 › 추가 › 로고, each part with the folder it opens.
// "추가/로고" → 전체 › 추가 › 로고. 조각마다 열 폴더 경로가 붙는다.
export function crumbs(path: string): Crumb[] {
  const parts = path.split("/").filter(Boolean);
  return [
    { label: "전체", path: "" },
    ...parts.map((label, index) => ({ label, path: parts.slice(0, index + 1).join("/") })),
  ];
}

export function childPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

// The folder part of a stored path; "" for a file at the top.
// 저장된 경로의 폴더 부분. 맨 위에 있는 파일이면 "".
export function folderOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut === -1 ? "" : path.slice(0, cut);
}

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, "");

// Name search that ignores spaces and case ("다정로고" finds "다정 로고.png").
// 띄어쓰기와 대소문자를 무시하는 이름 찾기 ("다정로고"로 "다정 로고.png"를 찾는다).
export function matchesName(name: string, query: string): boolean {
  const needle = squash(query);
  return needle === "" || squash(name).includes(needle);
}

export const KIND_LABELS: Record<DownloadKind, string> = {
  document: "자료 원본",
  shared: "공유 파일",
};

// Korean time whatever the viewer's clock zone, like the 시스템 tab.
// 시스템 탭처럼 보는 기기의 시간대와 상관없이 한국 시간.
const TIME = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const DAY = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  weekday: "short",
});
const SHORT_DAY = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
});

// "20:31".
export function kstTime(iso: string): string {
  return TIME.format(new Date(iso));
}

function withYear(iso: string, label: string, now: Date): string {
  const year = kstDate(new Date(iso)).slice(0, 4);
  return year === kstDate(now).slice(0, 4) ? label : `${year}년 ${label}`;
}

// "12월 25일 (금)"; the year goes in front when it is not this year.
// "12월 25일 (금)". 올해가 아니면 앞에 연도를 붙인다.
export function kstDayLabel(iso: string, now: Date = new Date()): string {
  return withYear(iso, DAY.format(new Date(iso)), now);
}

// "12월 25일", for when a file was shared.
// "12월 25일". 파일을 공유한 날에 쓴다.
export function kstShortDay(iso: string, now: Date = new Date()): string {
  return withYear(iso, SHORT_DAY.format(new Date(iso)), now);
}

export interface LogDay {
  key: string;
  label: string;
  entries: DownloadLogEntry[];
}

// Entries grouped by Korean day, days in the order they first appear (newest first from the api).
// 한국 날짜별로 묶는다. 날짜는 처음 나온 순서대로 (api가 최근 것부터 보낸다).
export function groupByDay(entries: DownloadLogEntry[], now: Date = new Date()): LogDay[] {
  const days = new Map<string, LogDay>();
  for (const entry of entries) {
    const key = kstDate(new Date(entry.created_at));
    const day = days.get(key);
    if (day) day.entries.push(entry);
    else days.set(key, { key, label: kstDayLabel(entry.created_at, now), entries: [entry] });
  }
  return [...days.values()];
}

// A person (name or email), a file name or a kind, ignoring spaces and case.
// 사람(이름이나 이메일), 파일 이름, 종류로 찾는다. 띄어쓰기와 대소문자는 무시한다.
export function filterLog(entries: DownloadLogEntry[], query: string): DownloadLogEntry[] {
  if (squash(query) === "") return entries;
  return entries.filter((entry) =>
    [entry.user_name, entry.user_email, entry.file_name, KIND_LABELS[entry.kind] ?? ""].some((field) =>
      matchesName(field, query),
    ),
  );
}
