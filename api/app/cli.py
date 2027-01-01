"""Dajung Ark CLI — MVP1 entry point (Dajung.md §8.2).

Dajung Ark CLI — MVP1 진입점 (Dajung.md §8.2).
Commands: ingest / ask / stats / invite / owner / president. Heavy modules are imported
lazily so the CLI stays responsive and later branches can fill in the implementations.
명령: ingest / ask / stats / invite / owner / president. 무거운 모듈은 지연 임포트한다 —
CLI 반응성을 지키고, 이후 브랜치가 구현을 채워 넣을 수 있게 한다.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Annotated

import typer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.logging import configure_logging
from api.app.db.models import User
from api.app.invitations import (
    ROLE_NAMES,
    CreatedInvitation,
    InvitationDaysError,
    InvitationPrefixAmbiguousError,
    InvitationPrefixNotFoundError,
    InvitationSummary,
    create_invitation,
    list_invitations,
    revoke_invitation,
)
from api.app.owners import (
    OwnerAlreadyExistsError,
    OwnerUserNotFoundError,
    claim_initial_owner,
)
from api.app.presidents import (
    PresidentTransferSummary,
    PresidentTransferValidationError,
    get_current_president,
    list_president_transfers,
    transfer_president,
)
from api.app.suggestions.pipeline import Suggestion, build_suggestions

app = typer.Typer(name="dajung", no_args_is_help=True, add_completion=False)
invite_app = typer.Typer(no_args_is_help=True, add_completion=False)
owner_app = typer.Typer(no_args_is_help=True, add_completion=False)
president_app = typer.Typer(no_args_is_help=True, add_completion=False)
app.add_typer(invite_app, name="invite", help="통과번호 관리")
app.add_typer(owner_app, name="owner", help="최초 owner 설정")
app.add_typer(president_app, name="president", help="회장 권한 관리")
graph_app = typer.Typer(no_args_is_help=True, add_completion=False)
app.add_typer(graph_app, name="graph", help="문서 그래프 — 목록 적재·확인 (ADR-031)")
info_app = typer.Typer(no_args_is_help=True, add_completion=False)
app.add_typer(info_app, name="info", help="현재 정보 페이지 (ADR-035)")

_FEE_FILE = Path("data/knowledge/rules/회비.md")

# Default CLI identity until serving-phase auth exists (Dajung.md §8.8).
# 서빙 단계 인증이 생기기 전까지의 CLI 기본 신원 (Dajung.md §8.8).
CLI_USER = {"id": "cli-local", "email": "local", "role": "owner"}

_NOT_IMPLEMENTED = "아직 구현되지 않았습니다 — 해당 브랜치({branch}) 머지 후 사용 가능합니다."


@app.callback()
def _init() -> None:
    configure_logging()


def _session_factory() -> async_sessionmaker[AsyncSession]:
    from api.app.db.base import SessionLocal

    return SessionLocal


async def _create_code(role: str, note: str | None, days: int) -> CreatedInvitation:
    factory = _session_factory()
    async with factory() as session:
        return await create_invitation(session, role=role, note=note, days=days)


async def _list_codes() -> list[InvitationSummary]:
    factory = _session_factory()
    async with factory() as session:
        return await list_invitations(session)


async def _revoke_code(prefix: str) -> InvitationSummary:
    factory = _session_factory()
    async with factory() as session:
        return await revoke_invitation(session, prefix)


async def _claim_owner(email: str) -> User:
    factory = _session_factory()
    async with factory() as session:
        return await claim_initial_owner(session, email)


class PresidentCliError(Exception):
    """Expected president-command failure rendered without a traceback.

    트레이스백 없이 표시할 회장 관리 명령의 예상 오류.
    """


async def _cli_owner(session: AsyncSession) -> User:
    owners = (await session.execute(select(User).where(User.role == "owner"))).scalars().all()
    if len(owners) != 1:
        raise PresidentCliError("owner 계정이 정확히 하나여야 합니다.")
    return owners[0]


async def _set_president(email: str, note: str | None) -> User:
    factory = _session_factory()
    async with factory() as session:
        owner = await _cli_owner(session)
        target = (
            await session.execute(select(User).where(User.email == email.strip().lower()))
        ).scalar_one_or_none()
        if target is None:
            raise PresidentCliError(f"사용자를 찾을 수 없습니다: {email}")
        try:
            return await transfer_president(session, actor=owner, to_user_id=target.id, note=note)
        except PresidentTransferValidationError as exc:
            raise PresidentCliError(str(exc)) from exc


async def _show_president() -> User | None:
    factory = _session_factory()
    async with factory() as session:
        await _cli_owner(session)
        return await get_current_president(session)


async def _president_history() -> list[PresidentTransferSummary]:
    factory = _session_factory()
    async with factory() as session:
        await _cli_owner(session)
        return await list_president_transfers(session)


@invite_app.command("create")
def invite_create(
    role: Annotated[
        str,
        typer.Option("--role", help="staff(집행부, 1–14일) 또는 member(일반 부원, 1–30일)"),
    ],
    note: Annotated[str | None, typer.Option("--note", help="수신자 메모")] = None,
    days: Annotated[int, typer.Option("--days", help="유효 기간(일)")] = 7,
) -> None:
    """Issue a reusable code for one role and show its plaintext exactly once.

    한 역할의 재사용 통과번호를 발급하고 평문을 정확히 한 번 표시한다.
    """
    try:
        created = asyncio.run(_create_code(role, note, days))
    except InvitationDaysError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from None
    typer.echo(f"통과번호: {created.code}")
    typer.echo(f"역할: {ROLE_NAMES[created.role]}")
    typer.echo(f"만료: {created.expires_at.isoformat()}")
    typer.echo(f"메모: {created.note or '-'}")
    typer.echo("만료 전까지 여러 명이 쓸 수 있습니다.")
    typer.echo("주의: 카카오톡·문자로만 전달하고 로그·파일에 기록하지 마세요.")


@invite_app.command("list")
def invite_list() -> None:
    """List safe invitation metadata without plaintext codes.

    평문 없이 안전한 통과번호 메타데이터를 조회한다.
    """
    rows = asyncio.run(_list_codes())
    typer.echo("평문 복원 불가 — SHA-256 해시만 저장됩니다.")
    typer.echo("ID       역할     메모                 만료                       상태    가입")
    if not rows:
        typer.echo("(없음)")
        return
    for row in rows:
        note = (row.note or "-")[:20]
        role_name = ROLE_NAMES.get(row.role, row.role)
        typer.echo(
            f"{str(row.id)[:8]} {role_name:<6} {note:<20} "
            f"{row.expires_at.isoformat():<26} {row.status:<5} {row.signups}명"
        )


@invite_app.command("revoke")
def invite_revoke(
    id_prefix: Annotated[str, typer.Argument(help="통과번호 ID 앞자리")],
) -> None:
    """Expire one invitation selected by an unambiguous ID prefix.

    모호하지 않은 ID prefix로 통과번호 하나를 즉시 만료한다.
    """
    try:
        revoked = asyncio.run(_revoke_code(id_prefix))
    except InvitationPrefixNotFoundError:
        typer.echo(f"일치하는 통과번호가 없습니다: {id_prefix}", err=True)
        raise typer.Exit(code=1) from None
    except InvitationPrefixAmbiguousError:
        typer.echo(f"ID prefix가 모호합니다: {id_prefix}", err=True)
        raise typer.Exit(code=1) from None
    typer.echo(f"폐기 완료: {str(revoked.id)[:8]}")


@owner_app.command("claim")
def owner_claim(
    email: Annotated[str, typer.Argument(help="가입한 최초 owner 이메일")],
) -> None:
    """Promote the first signed-up account to owner exactly once.

    최초 가입 계정을 정확히 한 번 owner로 승격한다.
    """
    try:
        owner = asyncio.run(_claim_owner(email))
    except OwnerAlreadyExistsError:
        typer.echo("이미 owner 계정이 존재합니다.", err=True)
        raise typer.Exit(code=1) from None
    except OwnerUserNotFoundError:
        typer.echo(f"사용자를 찾을 수 없습니다: {email}", err=True)
        raise typer.Exit(code=1) from None
    typer.echo(f"owner 승격 완료: {owner.name} <{owner.email}>")


@president_app.command("set")
def president_set(
    email: Annotated[str, typer.Argument(help="후임자 이메일")],
    note: Annotated[str | None, typer.Option("--note", help="인계 메모")] = None,
) -> None:
    """Appoint an active staff account as president.

    활성 운영진 계정을 회장으로 임명한다.
    """
    try:
        president = asyncio.run(_set_president(email, note))
    except PresidentCliError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from None
    typer.echo(f"회장 임명 완료: {president.name} <{president.email}>")


@president_app.command("show")
def president_show() -> None:
    """Show the current president.

    현재 회장을 표시한다.
    """
    try:
        president = asyncio.run(_show_president())
    except PresidentCliError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from None
    if president is None:
        typer.echo("현재 회장: (없음)")
        return
    typer.echo(f"현재 회장: {president.name} <{president.email}>")


@president_app.command("history")
def president_history() -> None:
    """Show permanent president transfer history newest first.

    영구 회장 인계 기록을 최신순으로 표시한다.
    """
    try:
        rows = asyncio.run(_president_history())
    except PresidentCliError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=1) from None
    if not rows:
        typer.echo("회장 인계 기록: (없음)")
        return
    for row in rows:
        previous = row.from_user.name if row.from_user is not None else "(없음)"
        typer.echo(
            f"{row.transfer.created_at.isoformat()} | {previous} -> {row.to_user.name} | "
            f"처리: {row.actor.name} | 메모: {row.transfer.note or '-'}"
        )


@app.command()
def ingest(
    target_dir: Annotated[Path, typer.Argument(help="인덱싱할 디렉토리")],
    rebuild: Annotated[
        bool, typer.Option("--rebuild", help="매니페스트 무시하고 전체 재인덱싱")
    ] = False,
    dry_run: Annotated[
        bool, typer.Option("--dry-run", help="파싱·청킹 통계만, 업서트 없음")
    ] = False,
) -> None:
    """Index local files into Qdrant.

    로컬 파일을 Qdrant에 인덱싱한다.
    """
    try:
        from api.app.ingest.pipeline import run_ingest
    except ImportError as exc:
        typer.echo(_NOT_IMPLEMENTED.format(branch="feat/cx-cli-ingest"))
        raise typer.Exit(code=1) from exc
    from api.app.ingest.header_backend import HeaderBackendUnavailableError
    from api.app.ingest.pipeline import InventoryMissingError

    try:
        report = run_ingest(target_dir, rebuild=rebuild, dry_run=dry_run)
    except (InventoryMissingError, HeaderBackendUnavailableError) as exc:
        typer.echo(f"중단: {exc}", err=True)
        raise typer.Exit(code=1) from exc
    typer.echo(report.summary())
    # A run that stopped early must not look like success to scripts.
    # 일찍 멈춘 실행이 스크립트에 성공처럼 보이면 안 된다.
    if report.aborted:
        raise typer.Exit(code=1)


@app.command()
def ask(
    question: Annotated[str, typer.Argument(help="질문")],
    route: Annotated[str, typer.Option("--route", help="auto|knowledge|handover")] = "auto",
    json_out: Annotated[bool, typer.Option("--json", help="JSON으로 출력")] = False,
    top_k: Annotated[int, typer.Option("--top-k", help="리랭크 상위 K")] = 0,
) -> None:
    """Ask a question against the indexed club knowledge.

    인덱싱된 동아리 지식에 질문한다.
    """
    from api.app.rag.answer import run_ask_graph

    try:
        typer.echo(
            run_ask_graph(question, user=CLI_USER, route=route, json_out=json_out, top_k=top_k)
        )
    except Exception as exc:
        # Unreachable Qdrant/API must fail cleanly, never with a traceback.
        # Qdrant·API에 못 닿으면 트레이스백 없이 깨끗하게 실패한다.
        typer.echo(
            f"실행 실패: {type(exc).__name__} — "
            f"Qdrant({settings.qdrant_url})·API 연결을 확인하세요."
        )
        raise typer.Exit(code=1) from exc


@app.command()
def stats() -> None:
    """Show Qdrant collection statistics.

    Qdrant 컬렉션 통계를 출력한다.
    """
    from api.app.rag.qdrant_store import collection_stats

    try:
        typer.echo(collection_stats())
    except Exception as exc:
        # Fail loudly but cleanly when Qdrant is unreachable (no traceback).
        # Qdrant에 못 닿으면 트레이스백 없이 명확하게 실패한다.
        typer.echo(f"Qdrant 연결 실패 ({settings.qdrant_url}): {type(exc).__name__}")
        raise typer.Exit(code=1) from exc


async def _suggestions_dry_run(days: int) -> list[Suggestion]:
    from datetime import UTC, datetime, timedelta

    async with _session_factory()() as session:
        return await build_suggestions(
            session,
            since=datetime.now(UTC) - timedelta(days=days),
            consent_version=None,
        )


@app.command()
def suggestions(
    dry_run: Annotated[bool, typer.Option("--dry-run", help="출력만 하고 저장하지 않는다")] = False,
    days: Annotated[int, typer.Option(help="며칠 전 대화부터 읽을지")] = 7,
) -> None:
    """Print note suggestions from staff chats and 👎 reasons (local model, design §11.3).

    집행부 대화와 👎 이유에서 노트 제안을 뽑아 출력한다 (로컬 모델, 설계 §11.3).
    Dry-run only for now: it reads chats regardless of the new consent and stores
    nothing, so only the owner runs it, on the server terminal.
    지금은 dry-run만: 새 동의와 관계없이 읽고 아무것도 저장하지 않으므로, owner만
    서버 터미널에서 돌린다.
    """
    if not dry_run:
        typer.echo("저장은 다음 PR에서 — 지금은 --dry-run만 됩니다.", err=True)
        raise typer.Exit(code=1)
    found = asyncio.run(_suggestions_dry_run(days))
    gaps = [s for s in found if s.kind == "gap"]
    facts = [s for s in found if s.kind == "fact"]
    typer.echo(f"빈칸 {len(gaps)}개 · 사실 후보 {len(facts)}개 (최근 {days}일, 저장 안 함)\n")
    for gap in gaps:
        typer.echo(f"[빈칸 ×{gap.count}] ({gap.source_kind}) {gap.text}")
    if gaps:
        typer.echo("")
    for fact in facts:
        target = (
            f"→ {fact.target.title} ({fact.target.score:.2f})" if fact.target else "→ 새 노트 후보"
        )
        typer.echo(f"[사실] ({fact.source_kind}) {fact.text}  {target}")


@app.command("curated-mark")
def curated_mark() -> None:
    """Flag already-indexed notes under data/knowledge/ as curated (one-off backfill).

    이미 색인된 data/knowledge/ 아래 노트에 curated 표시를 단다 (일회성 보충).
    New ingests set the flag themselves; this covers files indexed before it existed,
    without re-embedding. Safe to run again.
    새 인제스트는 스스로 표시를 단다. 이 명령은 그 전에 색인된 파일을 재임베딩 없이
    채운다. 다시 돌려도 안전하다.
    """
    from api.app.ingest.metadata import doc_id_for, is_curated
    from api.app.ingest.pipeline import load_manifest
    from api.app.rag.qdrant_store import mark_curated

    doc_ids = [doc_id_for(key) for key in load_manifest() if is_curated(Path(key))]
    try:
        mark_curated(doc_ids)
    except Exception as exc:
        typer.echo(f"Qdrant 연결 실패 ({settings.qdrant_url}): {type(exc).__name__}")
        raise typer.Exit(code=1) from exc
    typer.echo(f"정리 자료로 표시한 문서: {len(doc_ids)}개")


@app.command("minutes-restrict")
def minutes_restrict() -> None:
    """Make already-indexed meeting minutes president only (ADR-038, one-off).

    이미 색인된 회의록을 회장만 보게 한다 (ADR-038, 일회성).
    New ingests mark minutes themselves; this applies the rule to files indexed
    before it, without re-embedding. Safe to run again.
    새 인제스트는 스스로 표시한다. 이 명령은 그 전에 색인된 파일에 재임베딩 없이
    규칙을 입힌다. 다시 돌려도 안전하다.
    """
    from api.app.ingest.metadata import MINUTES_CATEGORY, MINUTES_ROLES
    from api.app.rag.qdrant_store import restrict_category

    try:
        restrict_category(MINUTES_CATEGORY, list(MINUTES_ROLES))
    except Exception as exc:
        typer.echo(f"Qdrant 연결 실패 ({settings.qdrant_url}): {type(exc).__name__}")
        raise typer.Exit(code=1) from exc
    typer.echo(f"{MINUTES_CATEGORY}: 회장만 보도록 표시했습니다.")


@app.command("pii-reindex")
def pii_reindex(
    dry_run: bool = typer.Option(False, "--dry-run", help="개수만 보고 색인하지 않음"),
) -> None:
    """Re-index files whose indexed text still holds 학번, phones or accounts (one-off).

    색인된 글에 학번·전화번호·계좌가 남은 파일만 다시 색인한다 (일회성).
    New ingests mask these numbers themselves (core/pii.py); this applies the rule
    to files indexed before it. Safe to run again: a clean index finds nothing.
    새 인제스트는 스스로 가린다 (core/pii.py). 이 명령은 그 전에 색인된 파일에 규칙을
    입힌다. 다시 돌려도 안전하다: 깨끗한 색인에서는 아무것도 찾지 않는다.
    """
    from api.app.ingest.metadata import doc_id_for
    from api.app.ingest.pipeline import load_manifest, reindex_files
    from api.app.rag.qdrant_store import doc_ids_with_pii

    try:
        dirty = doc_ids_with_pii()
    except Exception as exc:
        typer.echo(f"Qdrant 연결 실패 ({settings.qdrant_url}): {type(exc).__name__}")
        raise typer.Exit(code=1) from exc
    paths = [Path(key) for key in load_manifest() if doc_id_for(key) in dirty]
    missing = len(dirty) - len(paths)
    typer.echo(f"번호가 남은 문서: {len(dirty)}개 (매니페스트에 없는 문서 {missing}개)")
    if dry_run or not paths:
        return
    report = reindex_files(paths)
    typer.echo(report.summary())


@app.command("table-reindex")
def table_reindex(
    dry_run: bool = typer.Option(False, "--dry-run", help="개수만 보고 색인하지 않음"),
) -> None:
    """Re-index files whose indexed text shows table marks instead of a table (one-off).

    색인된 글이 표 대신 표 기호를 보여 주는 파일만 다시 색인한다 (일회성).
    New ingests cut a long table between rows with its header repeated and repair a
    header that disagrees with its rule row (ingest/tables.py); this applies both to
    files indexed before. Safe to run again: an index with sound tables finds nothing.
    새 인제스트는 긴 표를 줄 사이에서 자르며 머리줄을 되풀이하고, 구분선과 칸 수가 다른
    머리줄을 고친다 (ingest/tables.py). 이 명령은 그 전에 색인된 파일에 둘을 입힌다.
    다시 돌려도 안전하다: 표가 멀쩡한 색인에서는 아무것도 찾지 않는다.
    """
    from api.app.ingest.metadata import doc_id_for
    from api.app.ingest.pipeline import load_manifest, reindex_files
    from api.app.rag.qdrant_store import doc_ids_with_broken_tables

    try:
        broken = doc_ids_with_broken_tables()
    except Exception as exc:
        typer.echo(f"Qdrant 연결 실패 ({settings.qdrant_url}): {type(exc).__name__}")
        raise typer.Exit(code=1) from exc
    paths = [Path(key) for key in load_manifest() if doc_id_for(key) in broken]
    missing = len(broken) - len(paths)
    typer.echo(f"표가 깨진 문서: {len(broken)}개 (매니페스트에 없는 문서 {missing}개)")
    if dry_run or not paths:
        return
    report = reindex_files(paths)
    typer.echo(report.summary())


# How often overview-fill prints its progress, in documents.
# overview-fill이 진행 상황을 찍는 간격 (문서 수).
_OVERVIEW_PROGRESS_EVERY = 25


@app.command("overview-fill")
def overview_fill(
    dry_run: bool = typer.Option(False, "--dry-run", help="개수만 보고 쓰지 않음"),
) -> None:
    """Write the 자료 preview overview for documents indexed before it existed (one-off).

    요약이 생기기 전에 색인된 문서에 자료 미리 보기용 요약을 쓴다 (일회성).
    New ingests write it themselves; this fills older documents from their chunk
    headers, without re-embedding. Safe to run again: only documents with no overview
    are touched, so a stopped run continues where it left off (운하 2027-01-01).
    새 인제스트는 스스로 쓴다. 이 명령은 그 전 문서를 청크 헤더만 보고 재임베딩 없이
    채운다. 다시 돌려도 안전하다: 요약이 없는 문서만 건드리므로 멈춘 실행은 이어서
    채운다 (운하 2027-01-01).
    """
    from api.app.ingest.context_header import context_of, overview_for_document
    from api.app.ingest.header_backend import (
        HeaderBackendUnavailableError,
        check_header_backend,
    )
    from api.app.rag.qdrant_store import docs_missing_overview, set_doc_overview

    try:
        targets, total = docs_missing_overview()
    except Exception as exc:
        typer.echo(f"Qdrant 연결 실패 ({settings.qdrant_url}): {type(exc).__name__}")
        raise typer.Exit(code=1) from exc
    typer.echo(f"요약이 없는 문서: {len(targets)}개 (전체 {total}개)")
    if dry_run or not targets:
        return
    if settings.header_backend == "off":
        typer.echo("중단: 헤더 백엔드가 off라 요약을 쓸 수 없습니다.", err=True)
        raise typer.Exit(code=1)
    try:
        check_header_backend()
    except HeaderBackendUnavailableError as exc:
        typer.echo(f"중단: {exc}", err=True)
        raise typer.Exit(code=1) from exc

    filled = no_lines = failed = streak = 0
    for number, target in enumerate(targets, 1):
        if not any(context_of(header) for header in target.headers):
            # Nothing to write from: the chunk headers hold the metadata line only.
            # 쓸 재료가 없다: 청크 헤더에 메타데이터 줄만 있다.
            no_lines += 1
        else:
            overview = overview_for_document(
                target.source_file, target.category, target.semester, target.headers
            )
            if overview:
                set_doc_overview(target.doc_id, overview)
                filled += 1
                streak = 0
            else:
                failed += 1
                streak += 1
        # A model that is down would otherwise time out once per remaining document.
        # 모델이 내려가 있으면 남은 문서마다 시간 초과를 기다리게 된다.
        if streak >= settings.header_abort_after_failures:
            typer.echo(f"중단: 요약 호출이 연속 {streak}번 실패했습니다.", err=True)
            break
        if number % _OVERVIEW_PROGRESS_EVERY == 0:
            typer.echo(f"  {number}/{len(targets)}")
    typer.echo(
        f"요약을 채운 문서: {filled}개 · 맥락 줄이 없는 문서: {no_lines}개 · 실패: {failed}개"
    )
    if failed:
        typer.echo("실패한 문서는 다시 돌리면 이어서 채웁니다.")
        raise typer.Exit(code=1)


@app.command("roster-doc")
def roster_doc() -> None:
    """Write the staff roster note from the admin roster and index it.

    관리자 명단으로 운영진 명단 노트를 만들어 색인한다.
    """
    from api.app.roster_doc import refresh_roster_doc, roster_doc_path

    result = asyncio.run(refresh_roster_doc(_session_factory()))
    if result.path is None:
        typer.echo("등록된 명단이 없어 운영진 명단 문서를 지우고 색인에서 뺐습니다.")
    else:
        typer.echo(f"운영진 명단 문서: {roster_doc_path()}")
    summary = getattr(result.report, "summary", None)
    if callable(summary):
        typer.echo(summary())
    if not result.ok:
        typer.echo(
            "운영진 명단 문서를 만들지 못했거나 색인하지 못했습니다. 로그를 확인하세요.", err=True
        )
        raise typer.Exit(code=1)


if __name__ == "__main__":
    app()


@graph_app.command("load")
def graph_load() -> None:
    """Rebuild the document graph from the lists and the ingest manifest.

    목록과 ingest 매니페스트로 문서 그래프를 다시 만든다.
    """
    from api.app.kg import build

    async def run() -> str:
        async with _session_factory()() as session:
            return (await build.rebuild(session)).summary()

    try:
        typer.echo(asyncio.run(run()))
    except ValueError as exc:
        typer.echo(f"중단: {exc}", err=True)
        raise typer.Exit(code=1) from exc
    except Exception as exc:
        # Unreachable database: one line, no traceback; the previous graph stays.
        # DB에 못 닿으면 트레이스백 없이 한 줄. 이전 그래프는 그대로다.
        typer.echo(f"중단: 그래프 DB에 쓰지 못했습니다 ({type(exc).__name__})", err=True)
        raise typer.Exit(code=1) from exc


@graph_app.command("check")
def graph_check() -> None:
    """Validate the lists and show what a load would write — nothing is written.

    목록을 검증하고 적재 결과를 미리 보여 준다 — 아무것도 쓰지 않는다.
    """
    from api.app.kg import build

    try:
        typer.echo(build.preview())
    except ValueError as exc:
        typer.echo(f"중단: {exc}", err=True)
        raise typer.Exit(code=1) from exc


async def _init_info(source: Path) -> str:
    from api.app.info.indexing import reindex_info
    from api.app.info.seed import seed_from_fee

    factory = _session_factory()
    async with factory() as session:
        version = await seed_from_fee(session, source)
    return await reindex_info(version.id, factory)


@info_app.command("init")
def info_init(
    source: Annotated[
        Path, typer.Option("--from", help="첫 판의 '회비' 섹션으로 옮길 파일")
    ] = _FEE_FILE,
) -> None:
    """Create the first current-info version from the fee file, index it, retire the file.

    회비 파일로 첫 현재 정보 판을 만들고, 색인하고, 그 파일을 은퇴시킨다.
    """
    from api.app.info.seed import (
        InfoAlreadyStartedError,
        InfoOwnerMissingError,
        retire_fee_file,
    )

    if not source.is_file():
        typer.echo(f"파일이 없습니다: {source}", err=True)
        raise typer.Exit(code=1)
    try:
        status = asyncio.run(_init_info(source))
    except InfoAlreadyStartedError:
        typer.echo("이미 현재 정보 판이 있습니다 — init은 처음 한 번만 씁니다.", err=True)
        raise typer.Exit(code=1) from None
    except InfoOwnerMissingError:
        typer.echo("owner 계정이 없습니다 — 먼저 `dajung owner claim`.", err=True)
        raise typer.Exit(code=1) from None
    if status != "done":
        typer.echo(
            "판 1은 만들었지만 색인에 실패했습니다. 회비 파일은 그대로 둡니다 — "
            "`make ingest DIR=data/knowledge`로 색인한 뒤 init을 다시 쓰지 말고 회비 파일을 "
            "관리자 문서 탭에서 지우세요.",
            err=True,
        )
        raise typer.Exit(code=1)
    typer.echo(f"현재 정보 판 1 생성 · 색인 완료 · 회비 파일: {retire_fee_file(source)}")
