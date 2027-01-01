"""One-off access backfill for already-indexed meeting minutes (ADR-038).

이미 색인된 회의록에 접근 규칙을 입히는 일회성 보충 (ADR-038).
"""

from __future__ import annotations

from typing import Any

import pytest
from qdrant_client.models import FieldCondition, Filter, IsEmptyCondition, MatchValue, PayloadField
from typer.testing import CliRunner

from api.app import cli
from api.app.rag import qdrant_store


class _FakeClient:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def set_payload(self, **kwargs: Any) -> None:
        self.calls.append(kwargs)


def test_restrict_category_skips_curated_notes(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = _FakeClient()
    monkeypatch.setattr(qdrant_store, "get_client", lambda: fake)
    qdrant_store.restrict_category("운영/회의록", ["president"])
    [call] = fake.calls
    assert call["payload"] == {"restricted": True, "allowed_roles": ["president"]}
    assert call["points"] == Filter(
        must=[
            FieldCondition(key="category", match=MatchValue(value="운영/회의록")),
            # Minutes confirmed on the page are open to all 집행부 (ADR-048).
            # 페이지에서 확정한 회의록은 집행부 모두에게 열려 있다 (ADR-048).
            IsEmptyCondition(is_empty=PayloadField(key="minutes_id")),
        ],
        must_not=[FieldCondition(key="curated", match=MatchValue(value=True))],
    )


def test_minutes_restrict_command(monkeypatch: pytest.MonkeyPatch) -> None:
    applied: list[tuple[str, list[str]]] = []
    monkeypatch.setattr(
        qdrant_store, "restrict_category", lambda category, roles: applied.append((category, roles))
    )
    result = CliRunner().invoke(cli.app, ["minutes-restrict"])
    assert result.exit_code == 0, result.output
    assert applied == [("운영/회의록", ["president"])]
    assert "회장만" in result.output
