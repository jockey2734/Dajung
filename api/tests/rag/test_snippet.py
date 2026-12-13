"""Plain-text citation snippets (운하 2026-12-13).

인용 미리보기 일반 글 (운하 2026-12-13).
"""

from __future__ import annotations

from typing import Any

from api.app.rag.answer import citations_for
from api.app.rag.snippet import cited_sentence, plain_lines, snippet_for

# The live case: a Word table turned into Markdown, title repeated in the first row.
# 실제 사례: 워드 표가 마크다운으로 바뀌고 첫 줄에 제목이 되풀이된다.
TABLE_CHUNK = (
    "|  |\n| --- |\n| 동아리 성격과 매체 소개 |\n"
    "| ‘다정’은 성균관대학교 명륜 유일한 커피 차 동아리로, 학우들이 ‘여유’를 되찾는 "
    "힐링 동아리입니다.  저희는 2015년부터 현재까지 활동하고 있습니다. |"
)


def test_table_chunk_becomes_plain_text_without_the_title() -> None:
    snippet = snippet_for(TABLE_CHUNK, "동아리 성격과 매체 소개.docx", "", 160)
    assert snippet.startswith("‘다정’은 성균관대학교 명륜 유일한 커피 차 동아리로")
    assert "|" not in snippet
    assert "---" not in snippet
    assert "동아리 성격과 매체 소개" not in snippet


def test_marks_links_and_lists_are_dropped() -> None:
    lines = plain_lines(
        "## 회비\n- **학기당** 3만 원, [안내](https://x.test)\n> 인용 <br> 줄\n---\n1. `코드` 끝"
    )
    assert lines == ["회비", "학기당 3만 원, 안내", "인용 줄", "코드 끝"]


def test_starts_at_the_sentence_most_like_the_citing_one() -> None:
    text = (
        "동아리방은 학생회관 3층입니다. 정기활동은 매주 금요일 18시에 합니다. 회비는 3만 원입니다."
    )
    snippet = snippet_for(text, "기본.md", "정기활동은 매주 금요일 18시에 진행됩니다", 160)
    assert snippet.startswith("…정기활동은 매주 금요일 18시에 합니다.")


def test_long_text_is_cut_on_a_space_with_an_ellipsis() -> None:
    text = " ".join(["다정은 차와 커피를 함께 다루는 동아리입니다."] * 10)
    snippet = snippet_for(text, "a.md", "", 60)
    assert snippet.endswith("…")
    assert len(snippet) <= 61
    assert not snippet[:-1].endswith(" ")


def test_cited_sentence_is_the_one_holding_the_marker() -> None:
    answer = "다정은 커피·차 동아리입니다 [1]. 정기활동은 **금요일**입니다 [2][1].\n- 회비 [3]"
    assert cited_sentence(answer, 2) == "정기활동은 금요일입니다"
    assert cited_sentence(answer, 1) == "다정은 커피·차 동아리입니다"
    assert cited_sentence(answer, 3) == "회비"
    assert cited_sentence(answer, 9) == ""


def test_citations_carry_the_plain_snippet() -> None:
    reranked: list[dict[str, Any]] = [
        {
            "payload": {
                "source_file": "동아리 성격과 매체 소개.docx",
                "locator": "sec",
                "category": "행정/재등록",
                "semester": "2020",
                "text": TABLE_CHUNK,
            }
        }
    ]
    [cite] = citations_for("다정은 2015년부터 활동했습니다 [1].", reranked)
    assert cite["snippet"].startswith("…저희는 2015년부터 현재까지 활동하고 있습니다.")


def test_rows_cut_mid_table_are_flattened_too() -> None:
    # Chunks can start or end inside a table row.
    # 청크는 표 줄 중간에서 시작하거나 끝날 수 있다.
    lines = plain_lines("시음 | 녹차 | 30분 |\n| **발표** | 정리 |\n|  |  |")
    assert lines == ["시음 녹차 30분", "발표 정리"]


def test_lone_bold_marks_go_but_masks_stay() -> None:
    assert plain_lines("**강조가 잘린 끝\n번호 010-**-1234 끝**") == [
        "강조가 잘린 끝",
        "번호 010-**-1234 끝",
    ]
    # One line: the opening mark must not pair with the mask.
    # 한 줄 안: 여는 표시가 가림과 짝이 되면 안 된다.
    assert plain_lines("**잘린 강조 010-**-1234 끝") == ["잘린 강조 010-**-1234 끝"]
