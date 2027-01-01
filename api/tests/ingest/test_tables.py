"""Markdown table repair, row-wise cutting and the broken-table check (운하 2027-01-01).

마크다운 표 고치기, 줄 단위 자르기, 깨진 표 확인 (운하 2027-01-01).
Synthetic text only; the shapes are the ones found in the live index.
합성 텍스트만 사용. 모양은 라이브 색인에서 나온 것들이다.
"""

from __future__ import annotations

from api.app.ingest.tables import has_broken_table, repair_tables, split_table

_SOUND = "표 앞 문장.\n\n| 항목 | 금액 |\n| --- | --- |\n| 가상 품목 | 1000 |\n\n표 뒤 문장."


def test_sound_text_comes_back_exactly_as_written() -> None:
    assert repair_tables(_SOUND) == _SOUND
    prose = "표 없는 글.\n둘째 줄 | 세로선이 있는 글."
    assert repair_tables(prose) == prose
    # A row of dashes inside a sound table is a value, not noise.
    # 멀쩡한 표 안의 줄표 줄은 잡음이 아니라 값이다.
    dashes = "| 항목 | 금액 |\n| --- | --- |\n| - | - |"
    assert repair_tables(dashes) == dashes
    assert not has_broken_table(_SOUND)


def test_header_narrower_than_its_rule_row_is_widened() -> None:
    text = "| 가상 제목 |\n---|---\n가상 하나 | 첫째 설명\n가상 둘 | 둘째 설명"
    assert has_broken_table(text)
    fixed = repair_tables(text)
    assert fixed.splitlines()[:2] == ["| 가상 제목 |  |", "| --- | --- |"]
    assert fixed.splitlines()[2:] == ["가상 하나 | 첫째 설명", "가상 둘 | 둘째 설명"]
    assert not has_broken_table(fixed)


def test_rule_row_narrower_than_its_header_is_widened_and_extra_rules_dropped() -> None:
    text = "||가상 나라|\n|---|\n|가상 설명|\n가상 머리|가상 둘째|\n|---|\n|가상 설명 둘|"
    fixed = repair_tables(text)
    assert fixed.splitlines() == [
        "|  | 가상 나라 |",
        "| --- | --- |",
        "|가상 설명|",
        "가상 머리|가상 둘째|",
        "|가상 설명 둘|",
    ]
    assert not has_broken_table(fixed)


def test_one_cell_row_standing_alone_loses_its_bars() -> None:
    # A boxed title as the vision model writes it: at the top, in the middle, above prose.
    # 비전 모델이 적는 상자 안 제목: 맨 위, 가운데, 글 바로 위.
    text = "| 가상 제목 |\n\n첫째 줄.\n\n| 가상 소제목 |\n둘째 줄."
    assert has_broken_table(text)
    fixed = repair_tables(text)
    assert fixed == "가상 제목\n\n첫째 줄.\n\n가상 소제목\n둘째 줄."
    assert not has_broken_table(fixed)


def test_rows_that_are_not_alone_or_not_one_cell_keep_their_bars() -> None:
    for text in (
        "| 가상 하나 | 첫째 설명 |",  # two cells
        "| 가상 하나 |\n| 가상 둘 |",  # a table row below
        "가상 하나 | 첫째 설명\n| 가상 둘 |",  # a table line above
        "| 가상 제목 |\n| --- |\n| 가상 값 |",  # a real one-column table
        "|  |",  # nothing inside
        "| 가상 글 \\|",  # the last bar is escaped text
    ):
        assert repair_tables(text) == text


def test_rows_without_a_header_are_reported() -> None:
    assert has_broken_table("| 가상 하나 | 1000 |\n| 가상 둘 | 2000 |")
    # Half a row left by a character cut, then whole rows.
    # 글자 수로 잘려 남은 반쪽 줄, 그다음 온전한 줄.
    assert has_broken_table("상 셋 | 3000 |\n| 가상 넷 | 4000 |")
    assert has_broken_table("글.\n\n|---|\n")
    assert not has_broken_table("세로선 | 하나만 있는 글.")


def test_long_table_is_cut_between_rows_with_the_header_repeated() -> None:
    header = ["| 번호 | 이름 |", "| --- | --- |"]
    rows = [f"| {n} | 가상 이름 {n} |" for n in range(1, 41)]
    block = "\n".join(["표 설명 한 줄.", *header, *rows])
    pieces = split_table(block, 300)
    assert pieces is not None and len(pieces) > 2
    assert pieces[0].splitlines()[:3] == ["표 설명 한 줄.", *header]
    for piece in pieces[1:]:
        assert piece.splitlines()[:2] == header
    for piece in pieces:
        assert len(piece) <= 300
        assert not has_broken_table(piece)
    # Every row is in exactly one piece, whole.
    # 모든 줄이 온전한 채로 한 조각에만 있다.
    kept = [line for piece in pieces for line in piece.splitlines() if line not in header]
    assert kept == ["표 설명 한 줄.", *rows]


def test_headerless_rows_are_cut_between_rows_and_prose_is_not_a_table() -> None:
    rows = [f"| {n} | 가상 이름 {n} |" for n in range(1, 21)]
    pieces = split_table("\n".join(rows), 120)
    assert pieces is not None
    assert [line for piece in pieces for line in piece.splitlines()] == rows
    assert split_table("표가 아닌 글.\n둘째 줄.", 10) is None
    assert split_table("한 줄짜리 | 글", 5) is None


def test_one_row_longer_than_the_limit_stays_whole_for_the_caller() -> None:
    long_row = "| 1 | " + "가" * 400 + " |"
    block = "\n".join(["| 번호 | 글 |", "| --- | --- |", long_row, "| 2 | 짧은 글 |"])
    pieces = split_table(block, 200)
    assert pieces is not None
    assert long_row in pieces[0].splitlines()
    assert pieces[1].splitlines() == ["| 번호 | 글 |", "| --- | --- |", "| 2 | 짧은 글 |"]
