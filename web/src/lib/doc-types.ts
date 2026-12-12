// Korean names for the ingest doc_type values (api/app/ingest/metadata.py).
// An unknown value is shown as is, so a new type is visible rather than hidden.
// ingest doc_type 값의 한국어 이름 (api/app/ingest/metadata.py).
// 모르는 값은 그대로 보여 새 종류가 숨지 않게 한다.
const DOC_TYPE_LABELS: Record<string, string> = {
  admin_doc: "행정 서류",
  budget: "예산",
  checklist: "체크리스트",
  club_basics: "동아리 기본 정보",
  coffee_knowledge: "커피 지식",
  equipment: "도구",
  handover: "인수인계",
  knowledge: "지식",
  meeting: "회의",
  minutes: "회의록",
  misc: "기타",
  operation_rule: "운영 규칙",
  tea_knowledge: "차 지식",
};

export function docTypeLabel(docType: string): string {
  return DOC_TYPE_LABELS[docType] ?? docType;
}
