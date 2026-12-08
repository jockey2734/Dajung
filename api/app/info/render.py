"""Render current-info sections into the curated Markdown file (ADR-035).

현재 정보 섹션을 큐레이션 Markdown 파일로 만든다 (ADR-035).

Pure: no file or database access. The frontmatter keeps the keys
ingest/metadata.parse_frontmatter reads; `semester` is the semester of the save
so the reranker's newest-source rule prefers this file.

순수 함수: 파일·DB 접근 없음. frontmatter는 ingest/metadata.parse_frontmatter가
읽는 키만 둔다. `semester`는 저장한 학기라 리랭커의 최신 자료 규칙이 이 파일을 고른다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

INFO_TITLE = "다정 현재 정보"

# "# x" and "## x" at a line start; "### x" and "#tag" are left alone.
# 줄 처음의 "# x"·"## x". "### x"와 "#태그"는 그대로 둔다.
_TOP_HEADING = re.compile(r"^#{1,2}(?=\s)", re.MULTILINE)


@dataclass(frozen=True)
class Section:
    title: str
    body: str
    changed_on: str


def demote_headings(body: str) -> str:
    """Turn # and ## headings in a body into ### so a section never splits.

    본문의 #·## 제목을 ###으로 낮춰 섹션이 쪼개지지 않게 한다.
    """
    return _TOP_HEADING.sub("###", body)


def render_info(sections: list[Section], *, semester: str, today: date) -> str:
    """Return the whole file text; sections with an empty body are left out.

    파일 전체 글을 돌려준다. 본문이 빈 섹션은 뺀다.
    """
    lines = [
        "---",
        "# 이 파일은 앱의 '현재 정보' 페이지가 만든다. 직접 고치면 다음 저장 때 덮어쓴다.",
        "doc_type: operation_rule",
        "role: general",
        f"semester: {semester}",
        "topic: current_info",
        "sensitivity: low",
        "requires_hitl: false",
        "---",
        "",
        f"# {INFO_TITLE} ({today.isoformat()} 기준)",
    ]
    for section in sections:
        body = demote_headings(section.body.strip())
        if not body:
            continue
        lines += ["", f"## {section.title}", f"({section.changed_on} 수정)", "", body]
    return "\n".join(lines) + "\n"
