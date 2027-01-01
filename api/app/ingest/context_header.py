"""Contextual Retrieval headers (Dajung.md §8.7, ADR-031).

Contextual Retrieval 헤더 (Dajung.md §8.7, ADR-031).
The model says what the document is and what role each chunk plays; it does not
restate content. Output passes through the term list (prompts/terms.yaml).
모델은 문서가 무엇인지, 청크가 어떤 역할인지 쓴다 — 내용을 다시 요약하지 않는다.
출력은 용어 사전(prompts/terms.yaml)을 거친다.
Which model writes them is settings.header_backend (header_backend.py). A failed
document description raises so the pipeline fails the file; a failed chunk header
keeps the metadata line and is flagged.
어느 모델이 쓰는지는 settings.header_backend가 정한다 (header_backend.py). 문서
설명이 실패하면 예외를 내 파이프라인이 그 파일을 실패로 둔다. 청크 헤더가 실패하면
메타데이터 줄을 남기고 실패로 표시한다.
"""

from __future__ import annotations

import re
from typing import NamedTuple

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.ingest.chunker import Chunk
from api.app.ingest.header_backend import HeaderGenerationError, generate_text
from api.app.ingest.terms import Terms, get_terms

log = get_logger(__name__)

# Shared rules, tuned on qwen3.5:9b (2026-11-05): no names, keep proper nouns as written.
# 공통 규칙 (qwen3.5:9b로 조정, 2026-11-05): 이름 금지, 고유명사는 원문 표기 그대로.
_RULES = (
    "사람 이름은 쓰지 말고, 필요하면 직책(회장·총무 등)으로 쓰세요.\n"
    "원문에 나오는 행사·프로그램 이름과 영문 약어는 바꾸거나 풀어 쓰지 말고 "
    "원문 표기 그대로 쓰세요.\n"
)

_DOC_SUMMARY_PROMPT = (
    "다음 문서가 어떤 문서인지 설명하세요. 내용 요약이 아닙니다.\n"
    "- 문서 종류 (예: 기획서·회의록·결산·공지·인수인계서·세미나 자료)\n"
    "- 무엇을 위해 만든 문서인지 (목적·쓰임)\n"
    "- 관련 행사·학기·직책 (원문에 있을 때만)\n"
    "2문장 이내 한국어. 세부 수치·목록은 쓰지 말고, 원문에 없는 사실은 쓰지 마세요.\n\n"
    + _RULES
    + "{term_list}\n문서:\n{body}"
)

_CHUNK_HEADER_PROMPT = (
    "다음은 문서 「{source_file}」({category}, {semester})의 일부입니다.\n"
    "문서 설명: {doc_summary}\n\n"
    "아래 청크가 이 문서에서 어떤 부분이며 어떤 역할을 하는지 1문장, {max_chars}자 이내로 "
    "쓰세요.\n"
    '예: "행사 기획서 중 예산 항목의 장소 대여비 산출 근거 부분."\n'
    "청크 내용을 다시 요약하지 마세요. 원문에 없는 사실은 쓰지 마세요.\n\n"
    + _RULES
    + "{term_list}\n청크:\n{chunk_text}"
)

# The overview a person reads when opening a file in 자료 (운하 2027-01-01). It is written
# from the chunk headers only, never from the body, and is not embedded.
# 자료에서 파일을 연 사람이 읽는 문서 요약 (운하 2027-01-01). 본문이 아니라 청크 헤더만
# 보고 쓰며, 임베딩하지 않는다.
_DOC_OVERVIEW_PROMPT = (
    "자료 목록에서 이 파일을 누른 사람이 읽을 소개 글을 쓰세요.\n"
    "- 첫 문장: 언제의 어떤 문서인지 (시기, 종류와 쓰임). 시기는 아래 학기 칸이나 파일 이름에 "
    "있을 때만 쓰고, 없으면 쓰지 마세요.\n"
    "- 이어서: 무엇이 들어 있는지 문서 순서대로. 같은 종류를 나열할 때는 3개까지만 쓰고 "
    "'등'으로 줄이세요.\n"
    "- 전체 2~3문장, {max_chars}자 이내 한국어. '이 문서는'으로 시작하지 마세요.\n"
    "- 세부 수치·비밀번호는 쓰지 말고, 아래 설명에 없는 내용은 쓰지 마세요.\n\n"
    + _RULES
    + "{term_list}\n파일 이름: {source_file}\n분류: {category}\n학기: {semester}\n"
    "앞에서부터 나눈 부분별 설명:\n{parts}"
)

_CONTEXT_LINE = re.compile(r"(?:^|\n)\[맥락: (.*)\]\s*\Z", re.DOTALL)
_SENTENCE_END = re.compile(r"[.!?](?=\s|\Z)")

# Cap the document text sent for the one-shot summary.
# 1회 문서 요약에 보내는 본문 길이 상한.
_DOC_SUMMARY_MAX_CHARS = 6000
_CHUNK_PROMPT_MAX_CHARS = 1500


class HeaderResult(NamedTuple):
    """A chunk header and whether its model-written part failed.

    청크 헤더와, 모델이 쓰는 부분이 실패했는지 여부.
    """

    header: str
    failed: bool


def _term_line(terms: Terms, source: str) -> str:
    # Acronyms and club terms found in the source, named so the model keeps them as is.
    # 원문에서 찾은 약어·동아리 용어 — 이름을 짚어 줘야 모델이 그대로 쓴다.
    found = terms.to_keep(
        source,
        max_acronyms=settings.header_keep_max_acronyms,
        max_terms=settings.header_keep_max_terms,
    )
    return f"원문 표기 그대로 쓸 용어: {', '.join(found)}\n" if found else ""


def summarize_document(text: str) -> str:
    """One header-model call per document — what the document is.

    문서당 헤더 모델 1회 — 어떤 문서인지 설명.
    Returns "" when the backend is off; raises HeaderGenerationError on failure.
    백엔드가 off면 빈 문자열, 실패하면 HeaderGenerationError를 낸다.
    """
    if settings.header_backend == "off":
        return ""
    terms = get_terms()
    body = text[:_DOC_SUMMARY_MAX_CHARS]
    summary = generate_text(
        _DOC_SUMMARY_PROMPT.format(term_list=_term_line(terms, body), body=body)
    )
    return terms.unify(summary, source=body)


def header_for_chunk(
    chunk: Chunk,
    source_file: str,
    category: str,
    semester: str | None,
    doc_summary: str,
    ocr: bool = False,
) -> HeaderResult:
    """Build '[문서: …]\\n[맥락: …]'; on failure keep the first line and flag it.

    '[문서: …]\\n[맥락: …]' 헤더 생성. 실패 시 첫 줄만 남기고 실패로 표시한다.
    ocr: the text came from vision OCR — the first line says so (it can be misread).
    ocr: 본문이 비전 판독에서 왔다 — 첫 줄에 표시한다 (잘못 읽었을 수 있다).
    """
    # The semester sits in the embedded first line so a question that names one
    # ("2025-1 인수인계") matches it in sparse search; retrieval never filters by it.
    # 학기를 임베딩되는 첫 줄에 넣어, 학기를 직접 말한 질문("2025-1 인수인계")이 sparse
    # 검색에서 맞도록 한다. 검색은 학기로 거르지 않는다.
    semester_part = f" | 학기: {semester}" if semester else ""
    ocr_part = " | OCR" if ocr else ""
    base = (
        f"[문서: {source_file} | {chunk.locator} | 분류: {category or '미분류'}"
        f"{semester_part}{ocr_part}]"
    )
    if not doc_summary:
        return HeaderResult(base, failed=False)
    terms = get_terms()
    chunk_text = chunk.text[:_CHUNK_PROMPT_MAX_CHARS]
    # Newlines keep words from different fields from gluing into one acronym.
    # 줄바꿈으로 구분해 서로 다른 필드의 글자가 붙어 약어처럼 보이지 않게 한다.
    source = "\n".join((chunk_text, source_file, category, semester or ""))
    try:
        context = generate_text(
            _CHUNK_HEADER_PROMPT.format(
                source_file=source_file,
                category=category or "미분류",
                semester=semester or "학기 미상",
                doc_summary=doc_summary,
                max_chars=settings.header_context_max_chars,
                term_list=_term_line(terms, source),
                chunk_text=chunk_text,
            )
        )
    except HeaderGenerationError as exc:
        log.warning("chunk header failed", locator=chunk.locator, error=str(exc))
        return HeaderResult(base, failed=True)
    context = terms.unify(context, source=source)[: settings.header_context_max_chars].rstrip()
    return HeaderResult(f"{base}\n[맥락: {context}]" if context else base, failed=False)


def context_of(header: str) -> str:
    """The model-written [맥락: …] sentence of a chunk header; "" when it has none.

    청크 헤더에서 모델이 쓴 [맥락: …] 문장. 없으면 "".
    The first line ([문서: …]) is search metadata and is left out.
    첫 줄([문서: …])은 검색용 메타데이터라 뺀다.
    """
    match = _CONTEXT_LINE.search(header)
    return match.group(1).strip() if match else ""


def _whole_sentences(text: str, limit: int) -> str:
    # A reply cut by the token cap or longer than the limit ends mid-sentence; keep the
    # sentences that are whole. With no sentence end at all, keep the text as it is.
    # 토큰 상한에 잘렸거나 상한보다 긴 답은 문장 중간에서 끝난다. 온전한 문장만 남긴다.
    # 문장 끝이 하나도 없으면 글을 그대로 둔다.
    text = " ".join(text.split())[:limit].rstrip()
    ends = [match.end() for match in _SENTENCE_END.finditer(text)]
    return text[: ends[-1]] if ends else text


def overview_for_document(
    source_file: str, category: str, semester: str | None, headers: list[str]
) -> str:
    """One header-model call per document — what is inside, in order (운하 2027-01-01).

    문서당 헤더 모델 1회 — 무엇이 어떤 순서로 들어 있는지 (운하 2027-01-01).
    The model reads the [맥락: …] lines already written for the chunks, never the body.
    Returns "" when the backend is off, no chunk has a 맥락 line, or the call fails: the
    overview is only shown, not embedded, so a failure does not fail the file.
    모델은 청크마다 이미 써 둔 [맥락: …] 줄만 읽고 본문은 읽지 않는다. 백엔드가 off이거나,
    맥락 줄이 하나도 없거나, 호출이 실패하면 ""를 돌려준다. 요약은 보여 주기만 하고
    임베딩하지 않으므로 실패해도 그 파일을 실패로 두지 않는다.
    """
    if settings.header_backend == "off":
        return ""
    contexts = [context for context in map(context_of, headers) if context]
    if not contexts:
        return ""
    terms = get_terms()
    parts = "\n".join(f"{number}. {context}" for number, context in enumerate(contexts, 1))
    source = "\n".join((parts, source_file, category, semester or ""))
    try:
        overview = generate_text(
            _DOC_OVERVIEW_PROMPT.format(
                max_chars=settings.overview_max_chars,
                term_list=_term_line(terms, source),
                source_file=source_file,
                category=category or "미분류",
                semester=semester or "없음",
                parts=parts,
            )
        )
    except HeaderGenerationError as exc:
        log.warning("doc overview failed", file=source_file, error=str(exc))
        return ""
    return _whole_sentences(terms.unify(overview, source=source), settings.overview_cut_chars)
