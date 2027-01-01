import { describe, expect, it } from "vitest";

import { createdFileUrl, toCreatedFile } from "./created-file";

const RECORD = {
  id: "a".repeat(32),
  title: "신입 부원 안내문",
  version: 1,
  replaces: null,
  formats: ["docx", "pdf"],
  format: "pdf",
  created_on: "2027-01-01",
};

describe("toCreatedFile", () => {
  it("reads the api record and puts the asked format first", () => {
    expect(toCreatedFile(RECORD, "s1", "m1")).toEqual({
      sessionId: "s1",
      messageId: "m1",
      title: "신입 부원 안내문",
      createdOn: "2027-01-01",
      formats: ["pdf", "docx"],
    });
  });

  it("keeps Word first when no format was asked for", () => {
    expect(toCreatedFile({ ...RECORD, format: null }, "s1", "m1")?.formats).toEqual(["docx", "pdf"]);
  });

  it("lists only the formats that were built, and ignores unknown ones", () => {
    expect(toCreatedFile({ ...RECORD, formats: ["pdf", "hwp"], format: "docx" }, "s1", "m1")?.formats).toEqual([
      "pdf",
    ]);
  });

  it("is undefined for anything that is not a record with a file", () => {
    expect(toCreatedFile(undefined, "s1", "m1")).toBeUndefined();
    expect(toCreatedFile(null, "s1", "m1")).toBeUndefined();
    expect(toCreatedFile("file", "s1", "m1")).toBeUndefined();
    expect(toCreatedFile({ ...RECORD, formats: [] }, "s1", "m1")).toBeUndefined();
    expect(toCreatedFile({ ...RECORD, title: 3 }, "s1", "m1")).toBeUndefined();
  });
});

describe("createdFileUrl", () => {
  it("points at the message's file through the BFF", () => {
    const file = { sessionId: "s 1", messageId: "m/1" };
    expect(createdFileUrl(file, "docx")).toBe("/api/sessions/s%201/messages/m%2F1/file?format=docx");
    expect(createdFileUrl(file, "md")).toBe("/api/sessions/s%201/messages/m%2F1/file?format=md");
  });
});
