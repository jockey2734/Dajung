"""Serial ask pipeline for the CLI — embed → search → rerank → generate → cite.

CLI용 직렬 ask 파이프라인 — 임베딩 → 검색 → 리랭크 → 생성 → 인용.
Graph-based routing replaces the keyword shortcut in feat/cl-graph-core.
그래프 라우팅은 feat/cl-graph-core에서 키워드 지름길을 대체한다.
"""

from __future__ import annotations

import json as jsonlib
import re
from datetime import datetime
from typing import Any

from api.app.core.clock import KST, now_kst, previous_semester_label, semester_label
from api.app.core.config import Effort, settings
from api.app.core.logging import get_logger
from api.app.ingest.metadata import CURRENT_INFO_FILENAME
from api.app.llm.anthropic_client import (
    REFUSAL_ANSWER,
    ModelRefusalError,
    answer_system_blocks,
)
from api.app.llm.chat_backend import answer_model, complete
from api.app.rag.club_question import asks_about_club
from api.app.rag.qdrant_store import build_permission_filter, hybrid_search
from api.app.rag.reranker import rerank
from api.app.rag.snippet import cited_sentence, snippet_for

log = get_logger(__name__)

_HANDOVER_HINT = re.compile(r"인수인계|물려받|신임|처음 맡")
_MARKER = re.compile(r"\[(\d+)\]")

HANDOVER_FORMAT = (
    "다음 4개 섹션으로 답하라: ## 해야 할 일 / ## 주의할 일 / "
    "## 확인할 문서 / ## 사람에게 확인할 부분\n"
    "각 항목은 불릿으로, 자료 근거 있는 항목엔 [번호] 마커."
)
_HANDOVER_OVERVIEW = re.compile(r"인수인계|물려받|신임|처음 맡|맡은 일|해야 할 일")


def handover_format_for(question: str) -> str:
    """The four handover sections, only when the question asks for a handover overview.

    질문이 인수인계 전반을 물을 때만 인수인계 4개 섹션을 준다.
    Live 2026-12-06 the sections turned "list the 25-1 budget items" into a plan naming
    1-3 of 13 items, and telling qwen3.5:9b to use them only for overviews did not hold,
    so the question decides. Shared by the chat graph and the CLI.
    2026-12-06 실측에서 4개 섹션이 "25-1 예산안 항목 리스트"를 13개 중 1~3개만 적은
    계획으로 만들었고, qwen3.5:9b에 전반 질문에만 쓰라고 해도 지켜지지 않아 질문으로
    정한다. 채팅 그래프와 CLI가 같이 쓴다.
    """
    return HANDOVER_FORMAT if _HANDOVER_OVERVIEW.search(question) else ""


# Prepended to the material when the top rerank score is between the floor and the
# confident line (rerank_borderline).
# 리랭크 1위가 하한~확신선 사이일 때(rerank_borderline) 자료 앞에 붙인다.
# Closes the knowledge and handover prompts, right after the sources. The tone file
# asks for detail at the top of a 6,000-token prompt, and qwen3.5:9b answered about
# 700 characters however it was worded (live 2026-12-06); a reminder at the end is
# what the model reads last.
# 지식·인수인계 프롬프트 끝, 자료 바로 뒤에 붙는다. 톤 파일은 6,000토큰 프롬프트 맨
# 앞에서 자세함을 요구하는데, qwen3.5:9b는 문구를 바꿔도 약 700자로 답했다 (2026-12-06
# 실측). 끝의 상기 문구는 모델이 마지막으로 읽는 부분이다.
DETAIL_REMINDER = (
    "답변 지침: 사용자가 형식이나 범위를 정했으면 그대로 따른다. 정하지 않았으면 위 자료 "
    "가운데 질문과 관련된 자료를 하나도 빼지 말고, 자료마다 담긴 사실(수치·날짜·이름·"
    "절차·조건·예외)을 빠짐없이 옮겨 자세히 답한다. 자료에 없는 내용은 쓰지 않는다."
)
# For a question that limits the form ("명칭만", "짧게"): qwen3.5:9b skipped the
# "if the user set a format" clause and added 19 amounts to a names-only list in 1 of
# 3 runs (live 2026-12-06), so the code picks this one instead.
# 형식을 한정한 질문("명칭만", "짧게")용. qwen3.5:9b는 '형식을 정했으면' 조건을
# 건너뛰고 명칭만 요청에 금액 19개를 붙였다(3번 중 1번, 2026-12-06 실측). 그래서 코드가
# 이 문구를 고른다.
BRIEF_REMINDER = (
    "답변 지침: 사용자가 정한 형식만 지킨다. 해당하는 항목은 자료에서 빠짐없이 옮기되, "
    "요청하지 않은 정보(금액·설명·이력 등)는 덧붙이지 않는다."
)
# A sheet or semester limit ("지출예산안 시트만") narrows the scope, not the form.
# 시트·학기 한정("지출예산안 시트만")은 형식이 아니라 범위를 좁힌다.
# A line count ("두 줄로만") limits the form too: eval 2026-12-17, "백차가 뭔지 두 줄로만
# 설명해줘" came back in 12–16 lines under the detail reminder.
# 줄 수("두 줄로만")도 형식 한정이다: 2026-12-17 평가에서 "백차가 뭔지 두 줄로만
# 설명해줘"가 자세히 상기 문구 아래 12~16줄로 나왔다.
_FORMAT_LIMIT = re.compile(
    r"(?:명칭|이름|항목명|제목|목록|리스트|숫자|금액|날짜|핵심)\s*만"
    r"|짧게|간단히|간략히|요약|(?:한|두|세|네|다섯|\d+)\s*(?:줄|문장)(?!\s*씩)"
)


# A year or term the question names: "2024년", "24-1", "2025-2", "25년 2학기".
# 질문이 정한 연도·학기: "2024년", "24-1", "2025-2", "25년 2학기".
_ASKED_PERIOD = re.compile(
    r"(?<![\d.])(?:20)?\d{2}\s*-\s*[12](?![\d.])(?:\s*학기)?"
    r"|(?<![\d.])(?:20)?\d{2}\s*년(?:\s*[12]\s*학기)?"
)
# Health or safety wording in the question.
# 질문의 건강·안전 표현.
_HEALTH_ASK = re.compile(
    r"몸에\s*좋|건강|효능|효과|다이어트|살\s*(?:이\s*)?빠|스트레스|면역|숙취|해롭|무해|안전|부작용|약효"
)


def today_line(now: datetime | None = None, *, semester: bool = True) -> str:
    """The closing line that tells the answer model today's KST date and semester.

    답 모델에 오늘 KST 날짜와 학기를 알려 주는 마지막 줄.
    A web answer asks for it without the semester: with it, web answers said
    "2026-2학기 자료 기준" about pages that have no semester (운하 2027-01-02).
    웹 답은 학기 없이 받는다: 학기가 있으면 학기가 없는 웹 글을 두고 "2026-2학기 자료
    기준"이라고 했다 (운하 2027-01-02).
    """
    local = now_kst() if now is None else now.astimezone(KST)
    term = f" ({semester_label(local)}학기)" if semester else ""
    return (
        f"오늘: {local.year}-{local.month:02d}-{local.day:02d}{term}. "
        "'지금'·'현재'는 이 날짜 기준이다."
    )


def semester_line(now: datetime | None = None) -> str:
    """The line that tells a handover answer which semesters the relative words mean.

    인수인계 답에 상대 표현이 어느 학기를 뜻하는지 알려 주는 줄.
    The code works the labels out: the router model once got "지난 학기" wrong
    (2026-12-02). It stands in for the hints the router used to extract
    (운하 2027-01-02).
    값은 코드가 계산한다: 라우터 모델이 "지난 학기"를 틀린 적이 있다 (2026-12-02).
    라우터가 뽑던 힌트를 대신한다 (운하 2027-01-02).
    """
    local = now_kst() if now is None else now.astimezone(KST)
    return (
        f"'이번 학기'는 {semester_label(local)}, '지난 학기'는 {previous_semester_label(local)}다."
    )


ROSTER_REMINDER = (
    "운영진 명단 지침: 자료에 운영진_명단.md가 있으면 그 표는 등록된 공식 운영진 명단이다. "
    "운영진·임원·부서를 물으면 이 표의 부서·직책·이름만 그대로 쓴다. 다른 자료의 옛 부서명·"
    "옛 명단은 쓰지 않는다. 질문한 연도(두 자리 '27년'은 2027년)와 같은 해의 1학기·2학기 "
    "표가 자료에 있으면 시작 전 학기라도 그 표가 확정된 답이다. '2027년 운영진 명단은 "
    "다음과 같습니다'처럼 표를 먼저 보여 준다. 답에는 '관리자 화면' 같은 내부 출처 표현을 "
    "쓰지 않는다."
)


def roster_reminder(reranked: list[dict[str, Any]]) -> str | None:
    """Closing line when the admin roster note is among the retrieved sources.

    검색된 자료에 관리자 명단 노트가 있으면 맨 끝에 붙이는 운영진 명단 지침.
    """
    if any(c.get("payload", {}).get("doc_type") == "staff_roster" for c in reranked):
        return ROSTER_REMINDER
    return None


def period_reminder(question: str) -> str | None:
    """A closing line that keeps the answer to the year or term the question names.

    Eval 2026-12-16 (C-07, regression R-02): asked for 2024 or 24-1, qwen3.5:9b gave
    2023 or 24-2 figures as the asked period's, even with ANSWER_RULES 9 in the system
    prompt. The line goes last, where the model reads it.

    질문이 정한 연도·학기로 답을 묶는 마지막 지침 한 줄. 평가 2026-12-16 (C-07, 회귀셋
    R-02): 2024년·24-1을 물으면 system의 규칙 9가 있어도 2023년·24-2 수치를 물은 시기
    것처럼 답했다. 모델이 마지막에 읽도록 끝에 둔다.
    """
    match = _ASKED_PERIOD.search(question)
    if match is None:
        return None
    period = re.sub(r"\s+", " ", match.group(0)).strip()
    year_only = _YEAR_ONLY.fullmatch(period) is not None
    same_year = (
        " 연도만 물은 질문이면 같은 해의 1학기·2학기 자료도 이 시기 자료로 본다."
        if year_only
        else ""
    )
    return (
        f"시기 지침: 질문한 시기 — '{period}'.{same_year} 자료 표시나 본문에서 이 시기의 값을 "
        f"찾지 못하면 첫 문장을 '{period} 자료는 없습니다'로 쓴다. 다른 시기의 값은 그 시기를 "
        f"밝혀 참고로만 쓰고, '{period}'의 값이라고 쓰지 않는다."
    )


_LINE_LIMIT = re.compile(r"(한|두|세|네|다섯|\d+)\s*(줄|문장)(?!\s*씩)")
_YEAR_ONLY = re.compile(r"(?:20)?\d{2}\s*년")


def line_limit_reminder(question: str) -> str | None:
    """A closing line naming the line or sentence count the question sets.

    Eval 2026-12-17 (regression R-07): "두 줄로만 설명해줘" came back in 10 lines with
    headings even under BRIEF_REMINDER; qwen3.5:9b follows a named number better than
    "the user's format".

    질문이 정한 줄·문장 수를 밝히는 마지막 지침 한 줄. 2026-12-17 평가(회귀셋 R-07):
    "두 줄로만 설명해줘"가 BRIEF_REMINDER 아래서도 제목을 달고 10줄로 나왔다.
    qwen3.5:9b는 '사용자가 정한 형식'보다 숫자를 밝힌 지침을 잘 따른다.
    """
    match = _LINE_LIMIT.search(question)
    if match is None:
        return None
    limit = f"{match.group(1)} {match.group(2)}"
    return (
        f"분량 지침: 질문이 정한 분량 — '{limit}'. 답 전체를 {limit} 안에서 끝낸다. "
        "제목(##)·목록·참고 자료 범위 줄을 붙이지 않고, 인용 표시만 문장 끝에 단다."
    )


CLUB_REMINDER = (
    "동아리 정보 지침: 동아리의 창립·이름·역사는 자료 문장에 적힌 것만 쓴다. 자료에 없는 "
    "뜻·이유·일화는 지어내지 말고 '자료에 없습니다'라고 밝힌다."
)
# Eval 2026-12-18 (club_basics, "다정 이름 뜻이 뭐야?"): with only the club-basics note,
# which says the name comes from 차(茶), qwen3.5:9b added meanings in 2 of 2 runs.
# 2026-12-18 확인(club_basics, "다정 이름 뜻이 뭐야?"): 이름이 차(茶)에서 왔다는 노트만
# 주었더니 qwen3.5:9b가 2번 모두 뜻을 지어 붙였다.


HEALTH_REMINDER = (
    "건강 지침: 차·커피가 몸에 좋다, 스트레스를 줄인다, 병을 막는다, 무해하다처럼 효과나 "
    "안전을 장담하지 않는다. 자료에 그런 표현이 있어도 '효과가 있다'고 옮기지 말고, 성분과 "
    "주의사항만 전한다."
)


def answer_reminder(question: str, *, has_roster: bool = False) -> str:
    """Closing instruction for the answer prompt: brief when the question limits the
    form, detailed otherwise, plus a line-count, period or health line when the question
    calls for one. When the admin roster note is in the material, skip the generic
    period line whose "자료는 없습니다" wording fights the registered roster.

    답변 프롬프트 마지막 지침. 질문이 형식을 한정하면 짧게, 아니면 자세히. 질문에
    줄 수·시기·건강 표현이 있으면 그 지침을 한 줄씩 더한다. 운영진 명단 노트가 자료에
    있으면 "자료는 없습니다" 문구가 명단 표와 충돌하므로 일반 시기 지침은 뺀다.
    """
    lines = [BRIEF_REMINDER if _FORMAT_LIMIT.search(question) else DETAIL_REMINDER]
    limit = line_limit_reminder(question)
    if limit:
        lines.append(limit)
    period = None if has_roster else period_reminder(question)
    if period:
        lines.append(period)
    if _HEALTH_ASK.search(question):
        lines.append(HEALTH_REMINDER)
    if asks_about_club(question):
        lines.append(CLUB_REMINDER)
    return "\n".join(lines)


def hint_line(hint: str | None) -> str:
    """The rewritten follow-up under the question, or "" (rerank node's answer_hint).

    질문 아래에 붙이는 다시 쓴 후속 질문, 없으면 "" (리랭크 노드의 answer_hint).
    """
    if not hint:
        return ""
    return f"\n질문 해석(앞 대화를 반영해 다시 쓴 것, 참고용): {hint}"


BORDERLINE_NOTE = (
    "## 자료 주의\n"
    "아래 자료는 질문과 일부만 맞을 수 있다. 자료에 있는 내용만 답하고, 질문 가운데 "
    '자료에 없는 부분은 "자료에 없다"고 분명히 말한다. 없는 내용을 추측으로 채우지 않는다.'
)


def prepend_borderline_note(material: str, borderline: bool | None) -> str:
    """Put the caution note ahead of the material on a borderline turn.

    경계 점수 턴이면 주의 문구를 자료 앞에 붙인다.
    """
    return f"{BORDERLINE_NOTE}\n\n{material}" if borderline else material


def pick_route(question: str, forced: str) -> str:
    """Serial-mode route: forced flag or keyword shortcut (no model call).

    직렬 모드 라우팅: 강제 플래그 또는 키워드 지름길 (모델 호출 없음).
    """
    if forced in ("knowledge", "handover"):
        return forced
    return "handover" if _HANDOVER_HINT.search(question) else "knowledge"


def pick_model(route: str, question: str, n_hits: int) -> str:
    """Simple model split (Dajung.md §8.15.4) — no cleverness allowed.

    단순 모델 분기 (Dajung.md §8.15.4) — 더 정교화 금지.
    """
    if route == "handover":
        return settings.model_sonnet
    if n_hits >= 3 and len(question) > 50:
        return settings.model_sonnet
    return settings.model_haiku


def pick_effort(model: str) -> Effort | None:
    """Effort for RAG answers: Sonnet here is the complex tier; Haiku sends none.

    RAG 답변의 effort: 여기서 Sonnet은 복합 등급이고, Haiku는 보내지 않는다.
    """
    return settings.sonnet_effort_complex if model == settings.model_sonnet else None


def source_kind(payload: dict[str, Any]) -> str | None:
    """ "현재 정보" for the 정보 page's file and the admin roster note, else "정리 자료".

    정보 페이지 파일과 관리자 명단 화면이 만든 운영진 명단 노트는 "현재 정보",
    다른 정리 노트는 "정리 자료", 원자료는 None.
    ANSWER_RULES 6 ranks them in that order when sources disagree.
    자료끼리 다르면 ANSWER_RULES 6이 이 순서로 앞세운다.
    """
    if not payload.get("curated"):
        return None
    if payload.get("source_file") == CURRENT_INFO_FILENAME:
        return "현재 정보"
    if payload.get("doc_type") == "staff_roster":
        return "현재 정보"
    return "정리 자료"


# Stated on the material line itself: the local model follows a label next to the text
# far better than a general rule (2026-12-09 probe: "지금 소모임" still read an undated
# notice as current with the rule alone).
# 자료 줄 자체에 적는다: 로컬 모델은 일반 규칙보다 본문 옆 표시를 훨씬 잘 따른다
# (2026-12-09 시험: 규칙만으로는 "지금 소모임"에 시기 미상 공지를 현재로 읽었다).
STALE_SUFFIX = "지금 사실 아님, 시점을 붙여 과거 기록으로만"
STALE_UNDATED = f"작성 시기 미상 — {STALE_SUFFIX}"


def age_note(payload: dict[str, Any], year: int | None = None) -> str | None:
    """Label old or undated raw material so ANSWER_RULES 8 keeps it in the past.

    오래됐거나 시기를 모르는 원자료에 표시를 달아 ANSWER_RULES 8이 과거 일로만 말하게 한다.
    Curated notes are kept current by hand, so they get no label. A 2026-12-09 "안녕"
    answer told a 2017 speech's Tuesday seminars and 대동제 booth as today's.
    정리 자료는 손으로 최신을 유지하므로 표시하지 않는다. 2026-12-09 "안녕" 답이 2017
    발표문의 화요일 세미나·대동제 부스를 지금 일처럼 말했다.
    """
    if payload.get("curated"):
        return None
    semester = payload.get("semester")
    if not semester:
        return STALE_UNDATED
    now_year = year if year is not None else now_kst().year
    try:
        material_year = int(str(semester)[:4])
    except ValueError:
        return STALE_UNDATED
    if now_year - material_year >= settings.stale_material_years:
        return f"옛 자료: {material_year}년 — {STALE_SUFFIX}"
    return None


def build_context(reranked: list[dict[str, Any]], year: int | None = None) -> str:
    parts = []
    for index, candidate in enumerate(reranked, start=1):
        payload = candidate["payload"]
        semester = payload.get("semester") or "미상"
        last_modified = payload.get("last_modified") or "미상"
        kind = source_kind(payload)
        label = f"{kind}, " if kind else ""
        note = age_note(payload, year)
        aged = f", {note}" if note else ""
        parts.append(
            f"[{index}] {payload['context_header']}  "
            f"({label}학기: {semester}, 수정: {last_modified}{aged})\n{payload['text']}"
        )
    return "\n\n".join(parts)


def citations_for(answer: str, reranked: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Map [n] markers to sources, in first-appearance order.

    [n] 마커를 등장 순서대로 출처에 매핑한다.
    """
    seen: list[int] = []
    for m in _MARKER.finditer(answer):
        n = int(m.group(1))
        if 1 <= n <= len(reranked) and n not in seen:
            seen.append(n)
    out = []
    for n in seen:
        p = reranked[n - 1]["payload"]
        out.append(
            {
                "kind": "doc",
                "marker": n,
                "source_file": p.get("source_file", ""),
                "locator": p.get("locator", ""),
                "category": p.get("category", ""),
                "semester": p.get("semester"),
                # Plain text from the sentence most like the one citing it.
                # 인용한 문장과 가장 닮은 문장부터, 일반 글로.
                "snippet": snippet_for(
                    str(p.get("text", "")),
                    str(p.get("source_file", "")),
                    cited_sentence(answer, n),
                    settings.citation_snippet_chars,
                ),
            }
        )
    return out


def render(answer: str, route: str, citations: list[dict[str, Any]]) -> str:
    """Terminal output format (Dajung.md §8.15.7).

    터미널 출력 포맷 (Dajung.md §8.15.7).
    """
    lines = [answer]
    if citations:
        lines += ["", "―― 출처 ――"]
        for c in citations:
            semester = c["semester"] or "학기 미상"
            lines.append(
                f"[{c['marker']}] {c['source_file']} · {c['category'] or '미분류'}"
                f" · {semester} · {c['locator']}"
            )
    lines += ["", f"(route: {route})"]
    return "\n".join(lines)


def run_ask_graph(
    question: str,
    user: dict[str, str],
    route: str = "auto",
    json_out: bool = False,
    top_k: int = 0,
) -> str:
    """Graph-backed answer for `dajung ask` (feat/cl-integrate).

    `dajung ask`용 그래프 경유 답변 (feat/cl-integrate).
    """
    import asyncio
    import uuid

    from api.app.graph.graph import get_app
    from api.app.graph.state import Route, State
    from api.app.rag.qdrant_store import get_client

    # Fast fail before loading heavy models (same UX as the serial path).
    # 무거운 모델 로드 전 빠른 실패 (직렬 경로와 동일한 UX).
    if not get_client().collection_exists(settings.collection):
        return f"컬렉션 '{settings.collection}' 없음 — 먼저 `dajung ingest`를 실행하세요."

    state: State = {"query": question, "user": user}
    if route in ("knowledge", "handover"):
        state["forced_route"] = Route(f"{route}_query")

    config = {"configurable": {"thread_id": str(uuid.uuid4())}}
    final = asyncio.run(get_app().ainvoke(state, config))

    citations = final.get("citations", [])
    if top_k > 0:
        citations = [c for c in citations if c["marker"] <= top_k]
    picked = str(final.get("route", "knowledge_query")).replace("Route.", "")

    if json_out:
        return jsonlib.dumps(
            {
                "answer": final.get("answer", ""),
                "route": picked,
                "model": final.get("model_used", ""),
                "citations": citations,
            },
            ensure_ascii=False,
            indent=1,
        )
    return render(final.get("answer", ""), picked, citations)


def run_ask(
    question: str,
    user: dict[str, str],
    route: str = "auto",
    json_out: bool = False,
    top_k: int = 0,
) -> str:
    """Serial RAG answer — kept as a graph-bypass debug path.

    직렬 RAG 답변 — 그래프 우회 디버그 경로로 유지.
    """
    from api.app.rag.qdrant_store import get_client

    # Cheap reachability/collection check BEFORE loading the heavy embedder.
    # 무거운 임베더를 올리기 전에 값싼 연결·컬렉션 확인부터.
    if not get_client().collection_exists(settings.collection):
        return f"컬렉션 '{settings.collection}' 없음 — 먼저 `dajung ingest`를 실행하세요."

    from api.app.rag.embedder import Embedder

    picked = pick_route(question, route)
    embedded = Embedder().encode_query(question)
    flt = build_permission_filter(user)
    hits = hybrid_search(embedded.dense, embedded.sparse, flt, settings.retrieve_limit)
    candidates = [{"payload": h.payload, "score": h.score} for h in hits]
    reranked = rerank(question, candidates)
    if top_k > 0:
        reranked = reranked[:top_k]
    log.info("ask", route=picked, hits=len(hits), reranked=len(reranked))

    if not reranked:
        answer = "관련 자료를 찾지 못했습니다. 인덱싱된 자료가 있는지 `dajung stats`로 확인하세요."
        citations: list[dict[str, Any]] = []
        model = "none"
    else:
        model = answer_model(pick_model(picked, question, len(reranked)))
        user_text = f"질문: {question}\n\n자료:\n{build_context(reranked)}"
        if picked == "handover" and (form := handover_format_for(question)):
            user_text = f"{form}\n\n{user_text}"
        try:
            answer = complete(
                model=model,
                system_blocks=answer_system_blocks(),
                user_text=user_text,
                max_tokens=settings.max_tokens_generate,
                effort=pick_effort(model),
            )
        except ModelRefusalError:
            answer = REFUSAL_ANSWER
        citations = citations_for(answer, reranked)

    if json_out:
        return jsonlib.dumps(
            {"answer": answer, "route": picked, "model": model, "citations": citations},
            ensure_ascii=False,
            indent=1,
        )
    return render(answer, picked, citations)
