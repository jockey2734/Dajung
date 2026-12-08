"""Current-info Markdown rendering (ADR-035).

현재 정보 Markdown 생성 (ADR-035).
"""

from __future__ import annotations

from datetime import date

from api.app.info.render import Section, demote_headings, render_info
from api.app.ingest.metadata import parse_frontmatter

_TODAY = date(2026, 12, 9)


def _sections() -> list[Section]:
    return [
        Section(title="회비", body="학기당 30,000원.", changed_on="2026-12-01"),
        Section(title="쓰는 플랫폼", body="", changed_on="2026-12-01"),
        Section(title="집행부 결정", body="## 회의\n월 1회", changed_on="2026-12-09"),
    ]


def test_frontmatter_marks_current_info_for_the_given_semester() -> None:
    meta, body = parse_frontmatter(render_info(_sections(), semester="2026-2", today=_TODAY))
    assert meta == {
        "doc_type": "operation_rule",
        "role": "general",
        "semester": "2026-2",
        "topic": "current_info",
        "sensitivity": "low",
        "requires_hitl": False,
    }
    assert body.lstrip().startswith("# 다정 현재 정보 (2026-12-09 기준)")


def test_each_section_is_a_heading_with_its_change_date() -> None:
    text = render_info(_sections(), semester="2026-2", today=_TODAY)
    assert "## 회비\n(2026-12-01 수정)\n\n학기당 30,000원." in text
    assert "## 집행부 결정\n(2026-12-09 수정)" in text


def test_empty_sections_are_left_out() -> None:
    text = render_info(_sections(), semester="2026-2", today=_TODAY)
    assert "쓰는 플랫폼" not in text


def test_headings_inside_a_body_drop_below_the_section_level() -> None:
    text = render_info(_sections(), semester="2026-2", today=_TODAY)
    assert "### 회의" in text
    assert "\n## 회의" not in text


def test_demote_keeps_deeper_headings_and_hashtags() -> None:
    assert demote_headings("# a\n## b\n### c\n#해시태그") == "### a\n### b\n### c\n#해시태그"
