"""What each role may do (ADR-034).

역할별로 할 수 있는 일 (ADR-034).
"""

from __future__ import annotations

import pytest

from api.app.core.config import settings
from api.app.core.roles import daily_limit, has_term, is_executive


@pytest.fixture(autouse=True)
def _limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "daily_chat_limit", 20)
    monkeypatch.setattr(settings, "member_daily_chat_limit", 5)


@pytest.mark.parametrize(
    ("role", "executive", "limit", "term"),
    [
        ("owner", True, None, False),
        ("president", True, None, False),
        ("staff", True, 20, True),
        ("member", False, 5, False),
    ],
)
def test_role_table(role: str, executive: bool, limit: int | None, term: bool) -> None:
    assert is_executive(role) is executive
    assert daily_limit(role) == limit
    assert has_term(role) is term


def test_unknown_roles_are_not_executive() -> None:
    assert is_executive("guest") is False
