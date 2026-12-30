"""Follow-up question chips after an answer (운하 결정 2026-12-19).

답 뒤 후속 질문 칩 (운하 결정 2026-12-19).

Local qwen only, called after the answer has already been shown. Each session has at
most one running generation; a new question in the same session cancels it. Results
are stored in the answer's metadata so a reload does not call the model again.

로컬 qwen만, 답이 이미 표시된 뒤에 호출한다. 세션마다 도는 생성은 많아야 하나이고,
같은 세션에 새 질문이 오면 취소한다. 결과는 답 메타데이터에 저장해 새로고침 때 다시
모델을 부르지 않는다.
"""

from __future__ import annotations

import asyncio
import json
import re
import uuid
from html import escape
from typing import Any

import httpx

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.llm import llama_cpp_client

log = get_logger(__name__)

# Routes whose answers get follow-up chips: the two source-grounded answers.
# 후속 질문 칩을 붙이는 갈래: 자료에 근거한 두 답.
FOLLOW_UP_ROUTES: frozenset[str] = frozenset({"knowledge_query", "handover_query"})
# One reply wrapped in a code fence, or with text around the JSON array.
# 코드 펜스로 감쌌거나 JSON 배열 앞뒤에 글이 붙은 응답.
_ARRAY_RE = re.compile(r"\[.*\]", re.DOTALL)
_MAX_QUESTION_CHARS = 80

# Running generation per session; a new question cancels it.
# 세션별 실행 중 생성. 새 질문이 오면 취소한다.
_RUNNING: dict[uuid.UUID, asyncio.Task[list[str]]] = {}


def load_prompt() -> str:
    return (settings.prompts_dir / "follow_ups.md").read_text(encoding="utf-8").strip()


def build_user_text(question: str, answer: str) -> str:
    """Question and answer as tagged text; tags in the answer are escaped away.

    질문과 답을 태그로 감싼 글. 답 속 태그는 이스케이프해 무력화한다.
    """
    q = escape(question[: settings.followups_question_chars], quote=False)
    a = escape(answer[: settings.followups_answer_chars], quote=False)
    return f"<question>\n{q}\n</question>\n\n<answer>\n{a}\n</answer>"


def parse_questions(reply: str) -> list[str]:
    """Questions from the model reply; anything malformed is dropped, never raised.

    모델 응답의 질문들. 형식이 틀린 것은 버리고 예외를 내지 않는다.
    """
    match = _ARRAY_RE.search(reply)
    if match is None:
        return []
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return []
    if not isinstance(data, list):
        return []
    questions: list[str] = []
    seen: set[str] = set()
    for item in data:
        if not isinstance(item, str):
            continue
        text = re.sub(r"\s+", " ", item).strip()
        if not text or len(text) > _MAX_QUESTION_CHARS or text in seen:
            continue
        seen.add(text)
        questions.append(text)
        if len(questions) >= settings.followups_max:
            break
    return questions


async def generate_follow_ups(question: str, answer: str) -> list[str]:
    """One local qwen call for follow-up questions; a failed call yields none.

    로컬 qwen 호출 한 번으로 후속 질문. 실패하면 빈 목록.
    """
    options: dict[str, float | int] = {
        "temperature": settings.local_answer_temperature,
        "num_predict": settings.max_tokens_followups,
    }
    if settings.ollama_num_gpu is not None:
        options["num_gpu"] = settings.ollama_num_gpu
    body: dict[str, Any] = {
        "model": settings.local_answer_model,
        "messages": [
            {"role": "system", "content": load_prompt()},
            {"role": "user", "content": build_user_text(question, answer)},
        ],
        "stream": False,
        "think": False,
        "keep_alive": "5m",
        "options": options,
    }
    url = f"{settings.ollama_base_url.rstrip('/')}/api/chat"
    if llama_cpp_client.enabled():
        url = llama_cpp_client.chat_url()
        body = llama_cpp_client.chat_body(
            body["messages"],
            temperature=settings.local_answer_temperature,
            max_tokens=settings.max_tokens_followups,
        )
    try:
        async with httpx.AsyncClient(timeout=settings.followups_timeout_s) as client:
            response = await client.post(url, json=body)
            response.raise_for_status()
            data = response.json()
            if llama_cpp_client.enabled():
                return parse_questions(llama_cpp_client.read_reply(data))
    except Exception as exc:
        log.warning("follow-up generation failed", error=type(exc).__name__)
        return []
    content = data.get("message", {}).get("content", "") if isinstance(data, dict) else ""
    return parse_questions(str(content))


async def cancel_follow_ups(session_id: uuid.UUID) -> None:
    """Cancel the session's running follow-up generation, if any, and wait for it.

    그 세션에서 돌고 있는 후속 질문 생성을 취소하고 끝날 때까지 기다린다.
    """
    task = _RUNNING.pop(session_id, None)
    if task is None:
        return
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)


async def run_follow_ups(session_id: uuid.UUID, question: str, answer: str) -> list[str] | None:
    """Generate follow-ups as the session's single active task; None if cancelled.

    세션의 단일 활성 작업으로 후속 질문을 만든다. 취소됐으면 None.
    """
    await cancel_follow_ups(session_id)
    task: asyncio.Task[list[str]] = asyncio.create_task(generate_follow_ups(question, answer))
    _RUNNING[session_id] = task
    try:
        return await task
    except asyncio.CancelledError:
        current = asyncio.current_task()
        # Cancelled by a new question (not by server shutdown): report no result.
        # 새 질문 때문에 취소됨(서버 종료가 아님): 결과 없음으로 알린다.
        if task.cancelled() and (current is None or not current.cancelling()):
            return None
        raise
    finally:
        if _RUNNING.get(session_id) is task:
            _RUNNING.pop(session_id, None)
