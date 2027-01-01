"""The main text of a web page, and the passages of it that match a question.

웹 페이지의 본문, 그리고 그 가운데 질문과 맞는 문단.
"""

from __future__ import annotations

import math
import re
from typing import Any

import trafilatura
from bs4 import BeautifulSoup

from api.app.web.search import domain_of

# blog.naver.com's robots.txt forbids bot access for RAG: its posts are never
# fetched, and the search summary is used instead (운하 2027-01-02).
# blog.naver.com의 robots.txt가 RAG용 봇 접근을 금지한다: 본문은 받지 않고 검색 요약만
# 쓴다 (운하 2027-01-02).
_NAVER_BLOG = "blog.naver.com"
_BLOCKS = ["script", "style", "noscript", "nav", "header", "footer", "aside", "form", "iframe"]
_FRONT_MATTER = re.compile(r"---\n(.*?)\n---\n?", re.DOTALL)
_PARAGRAPH = re.compile(r"\n\s*\n")
_WORD = re.compile(r"[0-9A-Za-z가-힣]{2,}")
# Passage size: about this many characters, never more than the hard limit.
# 문단 크기: 이 글자 수 안팎, 상한을 넘지 않는다.
_PASSAGE = 450
_PASSAGE_MAX = 700


def is_naver_blog(url: str) -> bool:
    return domain_of(url) == _NAVER_BLOG


def _tidy(text: str) -> str:
    lines = [line.rstrip() for line in text.replace("\u200b", "").replace("\xa0", " ").splitlines()]
    out: list[str] = []
    blank = 0
    for line in lines:
        if line.strip():
            out.append(line)
            blank = 0
        else:
            blank += 1
            if blank == 1 and out:
                out.append("")
    return "\n".join(out).strip()


def _plain(page: str) -> tuple[str, str]:
    """(title, text) by tags alone: what is left after the page furniture is dropped.

    태그만 보고 뽑은 (제목, 글): 페이지 틀을 걷어 내고 남는 것.
    """
    soup = BeautifulSoup(page, "html.parser")
    title = soup.title.get_text(" ", strip=True) if soup.title else ""
    for tag in soup(_BLOCKS):
        tag.decompose()
    root: Any = soup.find("article") or soup.find("main") or soup.body or soup
    lines = [line.strip() for line in root.get_text("\n", strip=True).splitlines()]
    return title, "\n".join(line for line in lines if line)


def _article(page: str, url: str) -> tuple[str, str] | None:
    """(title, text) as an article, or None when the page does not read as one.

    기사로 읽은 (제목, 글). 기사 모양이 아니면 None.
    """
    try:
        extracted = trafilatura.extract(
            page,
            url=url,
            output_format="markdown",
            include_comments=False,
            include_tables=True,
            favor_recall=True,
            with_metadata=True,
        )
    except Exception:
        return None
    if not extracted:
        return None
    title = ""
    body = str(extracted)
    header = _FRONT_MATTER.match(body)
    if header:
        for line in header.group(1).splitlines():
            key, found, value = line.partition(":")
            if found and key.strip() == "title":
                title = value.strip().strip("\"'")
        body = body[header.end() :]
    return (title, body) if body.strip() else None


def extract_main(page: str, url: str) -> tuple[str, str]:
    """(title, main text) of an HTML page.

    HTML 페이지의 (제목, 본문).
    The article reading is used unless it found little and the plain text is clearly
    longer: list and board pages are not shaped like articles.
    기사 읽기를 쓰되, 찾은 글이 적고 태그로 뽑은 글이 뚜렷이 더 길면 그쪽을 쓴다: 목록과
    게시판 페이지는 기사 모양이 아니다.
    """
    plain_title, plain_text = _plain(page)
    article = _article(page, url)
    if article is not None:
        title, body = article
        body = _tidy(body)
        if len(body) >= 400 or len(body) >= 0.5 * len(plain_text):
            return title or plain_title, body
    return plain_title, _tidy(plain_text)


def _passages(text: str) -> list[str]:
    """The text in passages of about `_PASSAGE` characters, cut at paragraph lines.

    글을 `_PASSAGE`자 안팎의 문단으로, 문단 경계에서 자른다.
    """
    out: list[str] = []
    current = ""
    for paragraph in _PARAGRAPH.split(text):
        paragraph = paragraph.strip()
        if not paragraph:
            continue
        while len(paragraph) > _PASSAGE_MAX:
            cut = paragraph.rfind("\n", 0, _PASSAGE_MAX)
            cut = cut if cut > _PASSAGE_MAX // 2 else _PASSAGE_MAX
            if current:
                out.append(current)
                current = ""
            out.append(paragraph[:cut].strip())
            paragraph = paragraph[cut:].strip()
        if current and len(current) + len(paragraph) + 2 > _PASSAGE:
            out.append(current)
            current = paragraph
        else:
            current = f"{current}\n\n{paragraph}" if current else paragraph
    if current:
        out.append(current)
    return out


def _head(text: str, max_chars: int) -> str:
    if len(text) <= max_chars:
        return text
    cut = text.rfind("\n", 0, max_chars)
    return text[: cut if cut > max_chars // 2 else max_chars].rstrip()


def matching_text(text: str, question: str, max_chars: int) -> str:
    """The parts of `text` that best match the question, in page order, within
    `max_chars`; the top of the page when nothing matches.

    `text`에서 질문과 가장 잘 맞는 부분을 페이지 순서대로, `max_chars` 안에서. 맞는 것이
    없으면 페이지 앞부분.
    A word that is in fewer passages counts for more, and the opening passage is
    always kept: it says what the page is.
    적은 문단에만 나오는 낱말일수록 무겁게 세고, 첫 문단은 언제나 남긴다: 무슨 페이지인지
    알려 준다.
    """
    words = list(dict.fromkeys(_WORD.findall(question.lower())))
    passages = _passages(text)
    if not words or len(passages) < 3:
        return _head(text, max_chars)
    lowered = [passage.lower() for passage in passages]
    count = len(passages)
    weight = {w: math.log(1 + count / (1 + sum(w in p for p in lowered))) for w in words}
    scores = [sum(min(p.count(w), 3) * weight[w] for w in words) for p in lowered]
    if max(scores) <= 0:
        return _head(text, max_chars)
    picked = {0}
    used = len(passages[0]) + 2
    for index in sorted(range(count), key=lambda i: (-scores[i], i)):
        if scores[index] <= 0:
            break
        cost = len(passages[index]) + 2
        if index in picked or used + cost > max_chars:
            continue
        picked.add(index)
        used += cost
    return _head("\n\n".join(passages[i] for i in sorted(picked)), max_chars)
