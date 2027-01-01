"""Page reading: the main text of a page and the passages that match a question.

페이지 읽기: 페이지 본문과 질문에 맞는 문단.
"""

from __future__ import annotations

import pytest

from api.app.web import read
from api.app.web.read import extract_main, is_naver_blog, matching_text

_SENTENCE = (
    "서울 카페쇼는 해마다 가을에 열리는 커피 박람회로, 여러 나라의 로스터와 장비 업체가 모인다. "
)
ARTICLE = f"""<html><head><title>카페쇼 안내 | 시험 신문</title></head><body>
<nav>홈 로그인 회원가입 전체메뉴</nav>
<header>시험 신문 머리말</header>
<article><h1>카페쇼 안내</h1>
<p>{_SENTENCE * 3}</p>
<p>{_SENTENCE * 3}</p>
<p>입장권은 현장에서도 살 수 있다. {_SENTENCE * 2}</p>
</article>
<aside>많이 본 기사 목록</aside>
<footer>저작권 안내와 사업자 정보</footer>
<script>var tracking = "스크립트 글";</script>
</body></html>"""
BOARD = """<html><head><title>공지 게시판</title></head><body>
<nav>홈 로그인</nav>
<main><ul>
<li>1 가을 시음회 신청 안내</li><li>2 원두 공동 구매 일정</li><li>3 동아리방 이용 수칙</li>
</ul></main>
<footer>저작권 안내</footer></body></html>"""


def test_the_main_text_leaves_the_page_furniture_out() -> None:
    title, text = extract_main(ARTICLE, "https://news.example.com/a")
    assert "카페쇼 안내" in title
    assert "입장권은 현장에서도 살 수 있다." in text
    for furniture in ("회원가입", "머리말", "많이 본 기사", "사업자 정보", "스크립트 글"):
        assert furniture not in text


def test_a_list_page_keeps_its_rows() -> None:
    title, text = extract_main(BOARD, "https://club.example.com/board")
    assert title == "공지 게시판"
    assert "원두 공동 구매 일정" in text
    assert "저작권" not in text


def test_a_page_the_article_reading_gives_up_on_is_read_by_its_tags(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(read, "_article", lambda page, url: None)
    title, text = extract_main(BOARD, "https://club.example.com/board")
    assert title == "공지 게시판"
    assert text.splitlines()[0] == "1 가을 시음회 신청 안내"
    assert "로그인" not in text and "저작권" not in text


def test_a_thin_article_reading_loses_to_a_clearly_longer_tag_reading(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(read, "_article", lambda page, url: ("기사 제목", "짧은 글"))
    title, text = extract_main(ARTICLE, "https://news.example.com/a")
    assert title == "카페쇼 안내 | 시험 신문"
    assert "입장권은 현장에서도 살 수 있다." in text


def test_an_empty_page_gives_no_text() -> None:
    assert extract_main("<html><body></body></html>", "https://example.com/") == ("", "")


def _page(*paragraphs: str) -> str:
    return "\n\n".join(paragraphs)


def test_matching_passages_come_in_page_order_with_the_opening_kept() -> None:
    filler = "이 문단은 다른 이야기를 한다. " * 24
    text = _page(
        "박람회 소개: " + "행사를 알리는 머리 문단이다. " * 20,
        filler,
        "주차 안내: 행사장 주차장은 하루 이용권을 판다. " + "주차 관련 설명이 이어진다. " * 12,
        filler,
        "입장권 가격은 이만 원이다. " + "입장권 관련 설명이 이어진다. " * 14,
    )

    picked = matching_text(text, "입장권 가격 주차", 1400)

    assert len(picked) <= 1400
    assert picked.startswith("박람회 소개")
    assert picked.index("주차 안내") < picked.index("입장권 가격은")
    assert "다른 이야기" not in picked


def test_a_page_with_no_matching_word_gives_its_top() -> None:
    text = _page(*(f"{n}번 문단. " + "설명이 이어진다. " * 40 for n in range(6)))
    picked = matching_text(text, "전혀 없는 낱말", 500)
    assert picked.startswith("0번 문단.")
    assert len(picked) <= 500


def test_a_short_page_is_kept_whole() -> None:
    assert matching_text("짧은 본문이다.", "본문", 2000) == "짧은 본문이다."


@pytest.mark.parametrize(
    ("url", "blog"),
    [
        ("https://blog.naver.com/someone/223000000000", True),
        ("https://m.blog.naver.com/someone/223000000000", True),
        ("https://www.naver.com/", False),
        ("https://blog.example.com/post", False),
    ],
)
def test_naver_blog_posts_are_told_apart(url: str, blog: bool) -> None:
    assert is_naver_blog(url) is blog
