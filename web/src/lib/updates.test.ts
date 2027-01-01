import { describe, expect, it } from "vitest";

import {
  CURRENT_RELEASE,
  LAUNCH_VERSION,
  RELEASES,
  type Release,
  canSee,
  compareVersions,
  formatPeriodEnd,
  formatReleaseDate,
  formatReleasePeriod,
  isLaunched,
  latestReleases,
  visibleItems,
} from "@/lib/updates";

const DAY_MS = 24 * 60 * 60 * 1000;

function parts(release: Release): [number, number, number] {
  const [stage, bundle, touch] = release.version.split(".").map(Number);
  return [stage, bundle, touch];
}

// The day the bundle opened.
// 묶음을 연 날.
function opened(release: Release): string {
  return release.since ?? release.date;
}

function daysBetween(start: string, end: string): number {
  return (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS;
}

// The Monday of the date's Monday-to-Sunday week.
// 그 날짜가 든 주(월~일)의 월요일.
function mondayOf(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

// Service history rules (운하 brief, 2026-12-18; version rule 운하 2027-01-02).
// 서비스 기록 규칙 (운하 브리프, 2026-12-18; 버전 규칙 운하 2027-01-02).
describe("RELEASES", () => {
  it("always writes three parts, each version once", () => {
    const versions = RELEASES.map((release) => release.version);
    for (const version of versions) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it("lists the newest release first, by version and by date, with no overlap", () => {
    for (let i = 1; i < RELEASES.length; i += 1) {
      expect(compareVersions(RELEASES[i - 1].version, RELEASES[i].version)).toBeGreaterThan(0);
      expect(opened(RELEASES[i - 1]) > RELEASES[i].date, RELEASES[i - 1].version).toBe(true);
    }
    expect(CURRENT_RELEASE).toBe(RELEASES[0]);
  });

  it("marks the public launch as 1.0.0 on 2026-12-09", () => {
    const launch = RELEASES.find((release) => release.version === LAUNCH_VERSION);
    expect(launch?.date).toBe("2026-12-09");
    expect(RELEASES.filter((release) => !isLaunched(release)).every((r) => r.date < "2026-12-09")).toBe(true);
  });

  it("gives every release a title and at least one item", () => {
    for (const release of RELEASES) {
      expect(release.title.trim()).not.toBe("");
      expect(release.items.length).toBeGreaterThan(0);
    }
  });

  // One card = one bundle: a stage never shows the same middle number twice.
  // 카드 하나 = 묶음 하나: 한 단계 안에서 같은 가운데 번호가 두 번 나오지 않는다.
  it("keeps one card per bundle", () => {
    const bundles = RELEASES.map((release) => parts(release).slice(0, 2).join("."));
    expect(new Set(bundles).size).toBe(bundles.length);
  });

  // The middle number goes up at most once a Monday-to-Sunday week within a stage; a new
  // stage (x.0.0) is not a middle-number bump.
  // 가운데 번호는 한 단계 안에서 한 주(월~일)에 한 번까지만 오른다. 새 단계(x.0.0)는 가운데 번호를
  // 올린 것으로 치지 않는다.
  it("raises the middle number at most once a week", () => {
    const seen = new Set<string>();
    for (const release of RELEASES) {
      const [stage, bundle] = parts(release);
      if (bundle === 0) continue;
      const week = `${stage}:${mondayOf(opened(release))}`;
      expect(seen.has(week), release.version).toBe(false);
      seen.add(week);
    }
  });

  // The last number goes up at most once a day, so it never outruns the days since the
  // bundle opened; `since` is there exactly when it has gone up.
  // 끝 번호는 하루에 한 번까지만 오르므로 묶음을 연 뒤 지난 날수를 넘지 않는다. `since`는 끝
  // 번호가 오른 적이 있을 때만 있다.
  it("raises the last number at most once a day", () => {
    for (const release of RELEASES) {
      const touch = parts(release)[2];
      expect(release.since !== undefined, release.version).toBe(touch > 0);
      expect(opened(release) <= release.date, release.version).toBe(true);
      expect(touch, release.version).toBeLessThanOrEqual(daysBetween(opened(release), release.date));
    }
  });

  // A bundle opens with a new feature worth its title.
  // 묶음은 제목에 올릴 만한 새 기능과 함께 연다.
  it("has something new in every card", () => {
    for (const release of RELEASES) {
      expect(
        release.items.some((item) => item.kind === "new"),
        release.version,
      ).toBe(true);
    }
  });

  // Users read what they get, not how the code changed (운하 2026-12-22).
  // 쓰는 사람은 코드가 어떻게 바뀌었는지가 아니라 무엇을 얻는지를 읽는다 (운하 2026-12-22).
  it("uses no internal words", () => {
    const internal = /지침|안내 문구|프롬프트|라우트|라우팅|색인|리랭|검색 쪽|\.md\b|\bPR\b/;
    for (const release of RELEASES) {
      expect(release.title).not.toMatch(internal);
      for (const item of release.items) expect(item.text).not.toMatch(internal);
    }
  });

  // A card is a whole bundle now, so the cap is per card (운하 2027-01-02).
  // 이제 카드 하나가 묶음 전체라서 한도는 카드마다 센다 (운하 2027-01-02).
  it("keeps each card to 25 lines at most, with no line twice", () => {
    for (const release of RELEASES) {
      expect(release.items.length, release.version).toBeLessThanOrEqual(25);
      const texts = release.items.map((item) => item.text);
      expect(new Set(texts).size, release.version).toBe(texts.length);
    }
  });

  // The guide never states limits as numbers (they live in api config).
  // 안내에는 한도를 숫자로 쓰지 않는다 (api 설정에 있다).
  it("writes no limit numbers", () => {
    for (const release of RELEASES) {
      for (const item of release.items) {
        expect(item.text).not.toMatch(/\d+\s*(회|번|개|자|명|일|장)/);
      }
    }
  });
});

describe("canSee", () => {
  it("lets each role read only its own level and below", () => {
    expect(canSee("all", "member")).toBe(true);
    expect(canSee("staff", "member")).toBe(false);
    expect(canSee("staff", "staff")).toBe(true);
    expect(canSee("admin", "staff")).toBe(false);
    expect(canSee("admin", "president")).toBe(true);
    expect(canSee("owner", "president")).toBe(false);
    expect(canSee("owner", "owner")).toBe(true);
  });

  it("shows a failed /auth/me the 집행부 view without the admin part", () => {
    expect(canSee("staff", null)).toBe(true);
    expect(canSee("admin", null)).toBe(false);
    expect(canSee("owner", null)).toBe(false);
  });
});

describe("helpers", () => {
  it("picks the newest card the role can read", () => {
    const latest = latestReleases("member");
    expect(latest).toHaveLength(1);
    expect(latest[0]).toBe(RELEASES.find((release) => visibleItems(release, "member").length > 0));
    expect(latestReleases("staff")[0]).toBe(RELEASES[0]);
    // More on request, still only cards the role can read.
    // 더 달라고 하면 더 주되, 그 역할이 읽을 수 있는 카드만.
    const three = latestReleases("member", 3);
    expect(three).toHaveLength(3);
    expect(three.every((release) => visibleItems(release, "member").length > 0)).toBe(true);
  });

  it("formats dates with dots and orders versions numerically", () => {
    expect(formatReleaseDate("2026-12-16")).toBe("2026.12.16");
    expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
    expect(compareVersions("1.5.1", "1.5.0")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("writes a card's period, dropping the year the end shares with the start", () => {
    const card = { version: "1.3.5", title: "t", items: [] };
    expect(formatReleasePeriod({ ...card, date: "2026-12-30", since: "2026-12-21" })).toBe("2026.12.21–12.30");
    expect(formatReleasePeriod({ ...card, date: "2027-01-02", since: "2026-12-28" })).toBe(
      "2026.12.28–2027.01.02",
    );
    expect(formatReleasePeriod({ ...card, date: "2026-12-09" })).toBe("2026.12.09");
    expect(formatPeriodEnd("2026-12-21", "2026-12-30")).toBe("12.30");
  });
});

