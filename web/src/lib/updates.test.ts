import { describe, expect, it } from "vitest";

import {
  CURRENT_RELEASE,
  LAUNCH_VERSION,
  RELEASES,
  canSee,
  compareVersions,
  formatReleaseDate,
  isLaunched,
  latestReleases,
  visibleItems,
} from "@/lib/updates";

// Service history rules (운하 brief, 2026-12-18).
// 서비스 기록 규칙 (운하 브리프, 2026-12-18).
describe("RELEASES", () => {
  it("uses MAJOR.MINOR or MAJOR.MINOR.PATCH, each version once", () => {
    const versions = RELEASES.map((release) => release.version);
    for (const version of versions) expect(version).toMatch(/^\d+\.\d+(\.\d+)?$/);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it("lists the newest release first, by version and by date", () => {
    for (let i = 1; i < RELEASES.length; i += 1) {
      expect(compareVersions(RELEASES[i - 1].version, RELEASES[i].version)).toBeGreaterThan(0);
      expect(RELEASES[i - 1].date >= RELEASES[i].date).toBe(true);
    }
    expect(CURRENT_RELEASE).toBe(RELEASES[0]);
  });

  it("marks the public launch as 1.0 on 2026-12-09", () => {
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

  // One Korean day = at most one version (운하 2026-12-22).
  // 한국 날짜 하루 = 버전 하나까지 (운하 2026-12-22).
  it("has at most one release per date", () => {
    const dates = RELEASES.map((release) => release.date);
    expect(new Set(dates).size).toBe(dates.length);
  });

  // Since launch, a minor version has something new and a patch version has nothing new.
  // 출시 뒤로 가운데 번호 버전에는 새것이 있고, 끝 번호 버전에는 새것이 없다.
  it("bumps minor exactly when the day brings something new", () => {
    for (const release of RELEASES.filter(isLaunched)) {
      const isPatch = release.version.split(".").length === 3;
      const hasNew = release.items.some((item) => item.kind === "new");
      expect(hasNew, release.version).toBe(!isPatch);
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

  it("keeps each release to a dozen lines at most", () => {
    for (const release of RELEASES) expect(release.items.length, release.version).toBeLessThanOrEqual(12);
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
  it("picks the newest releases the role can read", () => {
    const latest = latestReleases("member");
    expect(latest).toHaveLength(3);
    expect(latest.every((release) => visibleItems(release, "member").length > 0)).toBe(true);
    expect(latest[0]).toBe(RELEASES.find((release) => visibleItems(release, "member").length > 0));
    // A staff-only release is skipped for members but shown to staff.
    // 집행부 전용 버전은 일반 부원에게는 건너뛰고 집행부에게는 보인다.
    expect(latestReleases("staff")[0]).toBe(RELEASES[0]);
  });

  it("formats dates with dots and orders versions numerically", () => {
    expect(formatReleaseDate("2026-12-16")).toBe("2026.12.16");
    expect(compareVersions("0.10", "0.9")).toBeGreaterThan(0);
    expect(compareVersions("1.5.1", "1.5")).toBeGreaterThan(0);
    expect(compareVersions("1.0", "1.0")).toBe(0);
  });
});
