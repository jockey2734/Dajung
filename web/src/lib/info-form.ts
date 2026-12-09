// The 현재 정보 page as a form (2026-12-09, 운하): short one-line fields on top
// (회비, 쓰는 플랫폼, plus any the editors add) and one free-text box for
// everything else. The API still stores a list of sections: each field is a
// section whose body is one line, and the free box is the section titled
// EXTRA_TITLE. No API change, and old versions stay readable.
// 현재 정보 페이지를 폼으로 (2026-12-09 운하): 위에 짧은 한 줄 항목(회비·쓰는 플랫폼
// + 집행부가 더한 것), 아래에 그 밖의 내용을 적는 자유 입력 칸 하나. API는 여전히
// 섹션 목록을 저장한다: 항목은 본문이 한 줄인 섹션, 자유 칸은 제목이 EXTRA_TITLE인
// 섹션. API는 그대로, 예전 판도 그대로 읽힌다.

export const EXTRA_TITLE = "추가 정보";
export const DEFAULT_FIELDS = ["회비", "쓰는 플랫폼"] as const;
export const MAX_SECTIONS = 20;

export type InfoField = { key: number; title: string; value: string; fixed: boolean };
export type InfoForm = { fields: InfoField[]; extra: string };
type Section = { title: string; body: string };

let lastKey = 0;
export const newFieldKey = () => ++lastKey;

const isDefault = (title: string) => (DEFAULT_FIELDS as readonly string[]).includes(title);

/** Build the form from saved sections.
 *
 * A saved section with more than one line (the old free-form layout) keeps its
 * field, now empty for a short answer, and its text moves into the free box
 * under a "### title" heading, so 다정 AI keeps knowing it after the next save.
 *
 * 저장된 섹션으로 폼을 만든다. 여러 줄인 섹션(예전 자유 형식)은 항목을 남기되 짧은
 * 답을 적도록 비우고, 글은 "### 제목" 아래로 자유 칸에 옮겨 다음 저장 뒤에도 다정
 * AI가 계속 안다.
 */
export function formFromSections(sections: Section[]): InfoForm {
  const fields: InfoField[] = [];
  const extras: string[] = [];
  const moved: string[] = [];
  for (const s of sections) {
    const body = s.body.trim();
    if (s.title === EXTRA_TITLE) {
      if (body) extras.push(body);
      continue;
    }
    const multiLine = body.includes("\n");
    if (multiLine) moved.push(`### ${s.title}\n${body}`);
    fields.push({ key: newFieldKey(), title: s.title, value: multiLine ? "" : body, fixed: isDefault(s.title) });
  }
  // The default fields always show, first and in their usual order.
  // 기본 항목은 늘 맨 앞에 정해진 순서로 보인다.
  const defaults = DEFAULT_FIELDS.map(
    (title) =>
      fields.find((f) => f.title === title) ?? { key: newFieldKey(), title, value: "", fixed: true },
  );
  const custom = fields.filter((f) => !isDefault(f.title));
  return { fields: [...defaults, ...custom], extra: [...extras, ...moved].join("\n\n") };
}

/** The sections a save sends: filled fields, then the free box if it has text.
 *
 * 저장할 때 보낼 섹션: 채운 항목, 그다음 글이 있으면 자유 칸.
 */
export function sectionsFromForm(form: InfoForm): Section[] {
  const sections: Section[] = form.fields
    .filter((f) => f.value.trim() || (!f.fixed && f.title.trim()))
    .map((f) => ({ title: f.title, body: f.value.trim() }));
  if (form.extra.trim()) sections.push({ title: EXTRA_TITLE, body: form.extra.trim() });
  return sections;
}
