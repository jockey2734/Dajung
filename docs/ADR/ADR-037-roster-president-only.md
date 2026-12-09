# ADR-037: 재등록 서류(부원 명단)는 owner·회장만 검색한다 — 역할 허용 목록

**상태:** 채택 (2026-12-09) · 결정 운하(2026-12-09) · 작성 Opus · 구현 `fix/roster-president-only`(이 ADR 동봉)

## 배경

- 2026-12-09 집행부 계정의 "안녕" 질문에 답이 2026-1 재등록 서류를 인용하며 신입·기존 부원의 이름과 학과를 나열했다.
- 재등록 서류(파일명에 `재등록`)에는 부원 약 130명의 이름·학과가 있다. 지금까지 `행정/재등록` → `admin_doc`, `restricted: false`, `sensitivity: low`라 집행부 누구의 검색에도 나왔다. 일반 부원은 정리 노트만 보므로(ADR-034 개정) 닿지 않았다.
- 기존 권한 모델은 owner 우회 + `allowed_users`(사용자 id) 두 길뿐이라 "회장"처럼 역할로 열 방법이 없었다. 회장은 해마다 바뀌어(회장 이양) id 목록으로는 맞출 수 없다.

## 결정

1. payload에 `allowed_roles: list[str]`(기본 `[]`)을 더한다. owner·부원이 아닌 사용자는 **restricted가 아님 / `allowed_users`에 id / `allowed_roles`에 역할** 중 하나면 본다. 역할이 없는 사용자 dict는 역할 길이 없다(닫는 쪽).
2. 같은 규칙을 세 곳이 쓴다: 1겹 Qdrant 필터(`build_permission_filter`), 2겹 권한 노드, 자료 목록. 2겹·자료 목록은 `rag/access.may_see` 하나를 공유한다.
3. 인제스트: 정리 노트가 아니고 파일명에 `재등록`이 있으면 `restricted: true`, `allowed_roles: ["president"]`. owner는 원래 전부 본다. 그래서 집행부(staff)는 재등록 서류를 답변에서도 자료 목록에서도 못 본다.
4. 덤: 파일명의 `24년`·`21년`(두 자리 + 년)을 연도로 읽는다. 학기가 비던 재등록 서류 몇 개가 연도를 얻는다.

## 대안

- **채팅에서 완전히 숨김(sensitivity high)**: 회장도 못 쓴다. 운하가 owner·회장을 골랐다.
- **`allowed_users`에 회장 id**: 회장이 바뀔 때마다 재색인해야 한다.
- **그대로 둠**: 인사말 하나에도 부원 명단이 나온다.

## 결과

- 기존 청크에는 `allowed_roles`가 없어 필터가 맞지 않는다 → 재등록 서류는 **재색인해야** restricted가 된다 (RUNBOOK §5.5, 매니페스트에서 해당 키 삭제 후 `make ingest`). 재색인 전에는 지금처럼 열려 있다.
- `allowed_roles` payload 인덱스는 새 컬렉션 생성 때만 만든다. 기존 컬렉션은 인덱스 없이 필터한다(문서 203개라 영향 없음).
- 권한 회귀 테스트(`test_permission.py`)에 회장·집행부·owner·부원·역할 없음 경우를 더했다.
