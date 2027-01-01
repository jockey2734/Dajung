"""The persona's answer-depth rule: a short question still gets a full answer.

페르소나의 응답 깊이 규칙: 질문이 짧아도 자료가 넉넉하면 충분히 답한다.
"""

from __future__ import annotations

from api.app.llm.anthropic_client import load_tone_prompt


def test_a_short_question_is_not_told_to_get_a_short_answer() -> None:
    # Live, 2026-12-06: "다정은 어떤 동아리예요?" got 549 characters, and the same
    # question asking for detail got 1065 — the old rule read a short question as
    # thin context and answered briefly.
    # 2026-12-06 실측: "다정은 어떤 동아리예요?"는 549자, 자세히를 붙인 같은 질문은
    # 1065자 — 예전 규칙이 짧은 질문을 얇은 맥락으로 읽고 짧게 답했다.
    tone = load_tone_prompt()
    assert "얇으면 핵심부터 짧게" not in tone
    assert "질문이 짧아도" in tone


def test_a_longer_answer_keeps_a_source_marker_on_each_listed_item() -> None:
    # Longer answers turn into lists; every item still needs its [번호] (answer rule 3).
    # 길어진 답은 목록이 되고, 항목마다 [번호]가 필요하다 (답변 규칙 3).
    tone = load_tone_prompt()
    assert "항목마다" in tone
    assert "[번호]" in tone


def test_little_material_is_not_padded() -> None:
    tone = load_tone_prompt()
    assert "늘려 쓰지 않는다" in tone


def test_detail_goes_under_headings_with_figures_copied_exactly() -> None:
    # Owner, 2026-12-06: "answer extremely detailed". Detail means every related fact from
    # the sources, under ## headings, with numbers, names and dates as written.
    # 운하 2026-12-06: "아주 자세히 답하라". 자세함은 자료의 관련 사실을 빠짐없이
    # ## 소제목 아래에, 숫자·이름·날짜는 적힌 그대로 옮기는 것이다.
    tone = load_tone_prompt()
    assert "소제목(## 제목)" in tone
    assert "자료에 적힌 그대로" in tone


def test_older_values_are_told_once_under_a_change_history_heading() -> None:
    # Live 2026-12-06: with four old sources saying 7 pm, the answer repeated 7 pm in
    # three to five sentences beside the current 18시.
    # 2026-12-06 실측: 옛 자료 넷이 7시라서 답이 지금 값 18시 옆에 7시를 3~5문장 되풀이했다.
    tone = load_tone_prompt()
    assert "## 바뀐 이력" in tone
    assert "한 번만" in tone


def test_detail_adds_no_glosses_the_sources_lack() -> None:
    # Live 2026-12-06: "MT (산불)" — a parenthetical note found in no source.
    # 2026-12-06 실측: "MT (산불)" — 어느 자료에도 없는 괄호 속 보충.
    tone = load_tone_prompt()
    assert "괄호 속 보충 설명" in tone


def test_a_given_answer_format_keeps_its_sections() -> None:
    # The handover answer comes with four fixed sections; detail goes inside them.
    # 인수인계 답은 고정 4개 섹션이 따로 주어진다. 자세함은 그 안에 담는다.
    tone = load_tone_prompt()
    assert "형식 지시가 따로 있으면" in tone


def test_the_answer_serves_the_purpose_of_the_question() -> None:
    # Live 2026-12-06: asked to list the 25-1 budget items, answers described a plan
    # ("목록화합니다") and sent the user to other people instead of listing.
    # 2026-12-06 실측: 25-1 예산안 항목을 뽑아 달라는데 답이 계획("목록화합니다")을
    # 설명하고 다른 사람에게 확인하라고 넘겼다.
    tone = load_tone_prompt()
    assert "질문의 목적" in tone
    assert "계획 문장을 쓰지 않는다" in tone
    assert "사람에게 확인하라는 말로 답을 대신하지 않는다" in tone


def test_the_chat_continues_from_the_earlier_turns() -> None:
    # Owner, 2026-12-06: "read previous chat and continue the conversation". A follow-up
    # such as "명칭만 뽑아줘. 지출예산안 시트만" narrows the previous answer, and a
    # format the user sets wins over the default detail.
    # 운하 2026-12-06: "이전 대화를 읽고 이어서 대화하라". "명칭만 뽑아줘. 지출예산안
    # 시트만" 같은 후속은 직전 답을 좁히는 요청이고, 사용자가 정한 형식이 기본 자세함보다
    # 우선한다.
    tone = load_tone_prompt()
    assert "이전 대화가 있으면 읽고 이어서 답한다" in tone
    assert "'답변 구성'보다 우선한다" in tone


def test_a_short_factual_question_still_gets_the_related_details() -> None:
    # Live 2026-12-06: with "answer directly" added, 회비 got 175 characters and 동아리방
    # 규칙 fell from about 1,500 to 640-950; short fact questions need the related details.
    # 2026-12-06 실측: '바로 답한다'를 넣자 회비 답은 175자, 동아리방 규칙은 약 1,500자에서
    # 640~950자로 줄었다. 짧은 사실 질문에도 관련 세부가 필요하다.
    tone = load_tone_prompt()
    assert "짧은 사실 질문도 핵심 답 뒤에" in tone
    assert "한두 줄뿐일 때만 짧게" in tone


def test_the_current_value_follows_curated_notes_first() -> None:
    # Curated-priority spec (2026-12-09): 현재 정보 > 정리 자료 > newest semester.
    # 정리 자료 우선 설계 (2026-12-09): 현재 정보 > 정리 자료 > 최신 학기.
    tone = load_tone_prompt()
    assert '"현재 정보"' in tone
    assert '"정리 자료"' in tone
    assert "학기(없으면 자료 이름)" in tone


def test_disputes_rest_on_the_material_not_a_club_rulebook() -> None:
    # Eval U6 2026-12-18: answers opened with "동아리 규약상 …" that no source held,
    # echoing the old principle "동아리 규약·과거 기록을 1차 기준으로".
    # 평가 U6 2026-12-18: 답이 자료에 없는 "동아리 규약상 …"으로 시작했다. 예전 원칙
    # "동아리 규약·과거 기록을 1차 기준으로"를 따라 쓴 것이다.
    tone = load_tone_prompt()
    assert "동아리 규약" not in tone
    assert "자료에 없는 규약이나 권장 기준을 근거로 대지 않는다" in tone


def test_the_other_person_may_be_a_member() -> None:
    # Live, 2027-01-02: a member's "오늘 뭐 마실까?" was answered "반갑습니다. 다정의
    # 운영진님." and "너는 누구야" got "운영진 업무 보조 AI" — the persona said it talks
    # with 운영진, and members use the chat too.
    # 2027-01-02 라이브: 부원의 "오늘 뭐 마실까?"에 "반갑습니다. 다정의 운영진님."이라고
    # 답했고 "너는 누구야"에는 "운영진 업무 보조 AI"라고 했다 — 페르소나가 운영진과
    # 대화한다고 적었는데 부원도 채팅을 쓴다.
    tone = load_tone_prompt()
    assert "운영진의 업무 보조" not in tone
    assert "너는 운영진과 채팅" not in tone
    assert "부원이나 운영진과 채팅" in tone
