"""Who writes chat replies: Claude over the Anthropic API or the local model.

채팅 응답을 누가 쓰는가: Anthropic API의 Claude 또는 로컬 모델.
settings.answer_backend: "anthropic" (default) passes every call to anthropic_client;
"local" sends it to the local model, so nothing leaves the server. Callers
keep picking Claude models; answer_model() names the model that will really reply.
settings.answer_backend: "anthropic"(기본)은 모든 호출을 anthropic_client로 넘기고,
"local"은 로컬 모델로 보내 서버 밖으로 나가는 것이 없다. 호출부는
그대로 Claude 모델을 고르고, answer_model()이 실제로 답할 모델 이름을 알려 준다.
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import AnswerBackend, Effort, settings
from api.app.core.logging import get_logger
from api.app.core.roles import is_executive
from api.app.llm import anthropic_client, local_llm
from api.app.llm.invented_basis import drop_invented_basis
from api.app.llm.number_spacing import fix_number_spacing
from api.app.llm.stray_words import LANGUAGE_RULE, accept_repair, repair_prompt, stray_words
from api.app.web import search as web_search

log = get_logger(__name__)

TRIMMED_NOTE = "\n\n(자료가 길어 뒷부분을 생략했습니다.)"


def _backend(backend: AnswerBackend | None) -> AnswerBackend:
    # A chat turn may pick its own backend (paid fallback, ADR-033); None = the setting.
    # 채팅 턴은 자기 백엔드를 고를 수 있다 (유료 대체, ADR-033). None이면 설정값.
    return settings.answer_backend if backend is None else backend


def answer_model(model: str, backend: AnswerBackend | None = None) -> str:
    """The model that will reply when a caller asks for `model`.

    호출부가 `model`을 요청했을 때 실제로 답할 모델.
    """
    return settings.llama_cpp_model if _backend(backend) == "local" else model


def provider_of(model_name: str) -> str:
    """Provider label stored with each reply: anthropic, llama_cpp or none.

    응답마다 저장하는 제공자 이름: anthropic, llama_cpp, none.
    """
    if model_name in ("", "none"):
        return "none"
    return "anthropic" if model_name.startswith("claude-") else "llama_cpp"


def web_search_available() -> bool:
    """Web search exists: our own search has its keys, or the backend is Anthropic,
    whose server tool searches.

    웹 검색이 있다: 자체 검색의 키가 있거나, 서버 도구로 검색하는 Anthropic 백엔드다.
    """
    return web_search.configured() or settings.answer_backend == "anthropic"


def web_open_to(user: dict[str, str] | None) -> bool:
    """Web search exists and this asker may use it.

    웹 검색이 있고 이 사람이 쓸 수 있다.
    Our own search is open to everyone, members too (운하 2027-01-02). Anthropic's
    is for 집행부 and up (ADR-034); a turn without a user (CLI) is an operator's.
    자체 검색은 부원을 포함해 모두가 쓴다 (운하 2027-01-02). Anthropic의 검색은 집행부
    이상만 쓴다 (ADR-034). 사용자가 없는 턴(CLI)은 운영자의 것이다.
    """
    if not web_search_available():
        return False
    if web_search.configured():
        return True
    role = (user or {}).get("role")
    return role is None or is_executive(role)


def complete(
    model: str,
    system_blocks: list[dict[str, Any]],
    user_text: str,
    max_tokens: int,
    effort: Effort | None = None,
    backend: AnswerBackend | None = None,
) -> str:
    """One non-streaming chat reply from the configured backend.

    설정된 백엔드의 비스트리밍 채팅 응답 1회.
    Same signature as anthropic_client.complete. On the local backend `model` and
    `effort` are ignored (thinking stays off) and refusals do not exist.
    anthropic_client.complete와 같은 시그니처. 로컬 백엔드에서는 `model`·`effort`를
    무시하고(생각은 끈다) 거절도 없다.
    Local replies end their system prompt with the Korean-only rule, stray
    Chinese/English words get one repair call (stray_words), and authority phrases the
    material never named are taken out (invented_basis).
    로컬 응답은 system 끝에 한국어 전용 규칙을 붙이고, 잘못 섞인 중국어·영어 단어는
    수리 호출을 한 번 하며 (stray_words), 자료에 없는 근거 구절은 뺀다 (invented_basis).
    `backend` overrides settings.answer_backend for one call (paid fallback, ADR-033).
    `backend`는 이 호출에 한해 settings.answer_backend를 덮어쓴다 (유료 대체, ADR-033).
    """
    if _backend(backend) == "anthropic":
        return anthropic_client.complete(model, system_blocks, user_text, max_tokens, effort)
    texts = [block["text"] for block in system_blocks if block.get("text")]
    system = "\n\n".join([*texts, LANGUAGE_RULE])
    prompt = _fit(system, user_text)
    answer = _local_chat(system, prompt, max_tokens, settings.local_answer_temperature)
    answer = _repair_stray_words(answer, system, prompt, max_tokens)
    return fix_number_spacing(_drop_invented_basis(answer, prompt))


def _drop_invented_basis(answer: str, prompt: str) -> str:
    """Take out authority phrases the prompt's material never named (llm/invented_basis).

    프롬프트 자료가 말한 적 없는 근거 구절을 뺀다 (llm/invented_basis).
    Checked against the prompt only: the system rules themselves mention 규약.
    Only the count is logged — the phrases sit in answers about club documents.
    프롬프트만 대조한다: system 규칙 문구에 규약이 나온다. 구절이 동아리 문서에 관한
    답에 있으므로 개수만 로그에 남긴다.
    """
    cleaned, dropped = drop_invented_basis(answer, prompt)
    if dropped:
        log.info("invented-basis dropped", phrases=dropped)
    return cleaned


def _local_chat(system: str, prompt: str, max_tokens: int, temperature: float) -> str:
    return local_llm.chat_once(
        prompt,
        system=system,
        max_tokens=max_tokens,
        timeout_s=settings.local_answer_timeout_s,
        temperature=temperature,
    )


def _repair_stray_words(answer: str, system: str, prompt: str, max_tokens: int) -> str:
    """One more local call to put stray Chinese/English words into Korean, if any.

    잘못 섞인 중국어·영어 단어가 있으면 로컬 호출을 한 번 더 해 한국어로 바꾼다.
    The answer is already written, so any failure keeps it as is. Only counts are
    logged — the words come from answers about club documents.
    답은 이미 나왔으므로 실패하면 그대로 둔다. 단어가 동아리 문서에 관한 답에서 나오므로
    개수만 로그에 남긴다.
    """
    allowed = f"{system}\n{prompt}"
    words = stray_words(answer, allowed)
    if not words:
        return answer
    try:
        repaired = _local_chat(LANGUAGE_RULE, repair_prompt(answer, words), max_tokens, 0)
    except Exception as exc:
        log.warning("stray-word repair failed", words=len(words), error=type(exc).__name__)
        return answer
    kept = accept_repair(answer, repaired, allowed)
    log.info("stray-word repair", words=len(words), accepted=kept is not answer)
    return kept


def _fit(system: str, user_text: str) -> str:
    """Cut the prompt's tail so system + prompt stay under the local cap.

    system + 프롬프트가 로컬 상한을 넘지 않도록 프롬프트 끝을 자른다.
    The server refuses a prompt that does not fit its context; the tail holds the
    lowest-ranked sources. Only sizes are logged — the prompt holds club documents.
    서버는 컨텍스트에 안 들어가는 프롬프트를 거절한다. 끝에는 순위가 가장 낮은 자료가 있다.
    프롬프트에 동아리 문서가 들어 있어 크기만 로그에 남긴다.
    """
    cap = settings.local_answer_max_prompt_chars
    if len(system) + len(user_text) <= cap:
        return user_text
    keep = max(cap - len(system) - len(TRIMMED_NOTE), 0)
    log.warning(
        "local prompt trimmed",
        system_chars=len(system),
        prompt_chars=len(user_text),
        cap=cap,
    )
    return user_text[:keep] + TRIMMED_NOTE
