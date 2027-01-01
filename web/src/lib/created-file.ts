// A file made inside an answer (운하 2027-01-01). The api keeps a small record in the
// message metadata (`created_file`) and sends the same record in the `file` stream
// event. The page keeps only what the card shows and where the file is downloaded.
// 답 안에서 만든 파일 (운하 2027-01-01). api는 메시지 metadata(`created_file`)에 작은 기록을
// 남기고, 같은 기록을 `file` 스트림 이벤트로 보낸다. 화면은 카드에 보일 것과 받을 주소만 둔다.

export type CreatedFileFormat = "docx" | "pdf";

const FORMATS: readonly CreatedFileFormat[] = ["docx", "pdf"];

export const CREATED_FILE_LABELS: Record<CreatedFileFormat, string> = { docx: "Word", pdf: "PDF" };

export interface CreatedFile {
  sessionId: string;
  messageId: string;
  title: string;
  // Korean date, YYYY-MM-DD.
  // 한국 날짜, YYYY-MM-DD.
  createdOn: string;
  // What can be downloaded, the format the person asked for first.
  // 받을 수 있는 형식. 요청한 형식이 앞에 온다.
  formats: CreatedFileFormat[];
}

// Read the api record; undefined when it is not one (an older row, a failed save).
// api 기록을 읽는다. 기록이 아니면 undefined (예전 행, 저장 실패).
export function toCreatedFile(raw: unknown, sessionId: string, messageId: string): CreatedFile | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const record = raw as Record<string, unknown>;
  const listed: unknown[] = Array.isArray(record.formats) ? record.formats : [];
  const formats = FORMATS.filter((format) => listed.includes(format));
  if (typeof record.title !== "string" || formats.length === 0) return undefined;
  const asked = formats.find((format) => format === record.format);
  return {
    sessionId,
    messageId,
    title: record.title,
    createdOn: typeof record.created_on === "string" ? record.created_on : "",
    formats: asked ? [asked, ...formats.filter((format) => format !== asked)] : formats,
  };
}

// Where the browser downloads the file, or reads its preview ("md"); the BFF adds the login.
// 브라우저가 파일을 받거나 미리 보기("md")를 읽는 주소. 로그인은 BFF가 붙인다.
export function createdFileUrl(
  file: Pick<CreatedFile, "sessionId" | "messageId">,
  format: CreatedFileFormat | "md",
): string {
  const session = encodeURIComponent(file.sessionId);
  const message = encodeURIComponent(file.messageId);
  return `/api/sessions/${session}/messages/${message}/file?format=${format}`;
}
