"""Shared files named in the notes an answer cites (운하 2027-01-01, ADR-042).

답이 인용한 노트에 이름이 적힌 공유 파일 (운하 2027-01-01, ADR-042).

A curated note writes file names as code, e.g. `추가/로고.png`. When an answer cites
that part of the note and the file is shared, the answer keeps the file's id and the
chat shows its card. The model neither picks files nor writes links, and the question's
words play no part.
정리 노트는 파일 이름을 코드로 적는다(예: `추가/로고.png`). 답이 노트의 그 부분을 인용했고
그 파일이 공유되어 있으면, 답에 파일 id를 남기고 채팅이 카드를 보여 준다. 모델은 파일을
고르지도 링크를 쓰지도 않고, 질문의 낱말도 보지 않는다.
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from collections.abc import Iterable, Mapping
from typing import Any

_CODE_SPAN = re.compile(r"`([^`]+)`")


def _plain(name: str) -> str:
    # A wrapped note line can break a name; file names on disk may be decomposed Hangul.
    # 노트의 줄바꿈이 이름을 가를 수 있고, 디스크의 파일 이름은 풀어쓴 한글일 수 있다.
    return unicodedata.normalize("NFC", " ".join(name.split()))


def named_shared_files(
    citations: Iterable[Mapping[str, Any]],
    reranked: list[dict[str, Any]],
    shared: Mapping[uuid.UUID, str],
) -> list[uuid.UUID]:
    """Ids of shared files whose name or path the cited notes write as code.

    인용된 노트가 코드로 적은 이름이나 경로에 맞는 공유 파일의 id.
    `shared` maps an id to its data_dir-relative path. A name that fits two shared
    files is skipped: no card rather than the wrong file.
    `shared`는 id와 data_dir 기준 경로. 공유 파일 둘에 맞는 이름은 건너뛴다: 엉뚱한
    파일을 주느니 카드를 내지 않는다.
    """
    keys = {file_id: "/" + _plain(path) for file_id, path in shared.items()}
    found: list[uuid.UUID] = []
    for citation in citations:
        marker = citation.get("marker")
        if citation.get("kind") != "doc" or not isinstance(marker, int):
            continue
        if not 1 <= marker <= len(reranked):
            continue
        payload = reranked[marker - 1].get("payload", {})
        if not payload.get("curated"):
            continue
        for span in _CODE_SPAN.findall(str(payload.get("text", ""))):
            name = _plain(span).removeprefix("data/")
            matches = [file_id for file_id, key in keys.items() if key.endswith("/" + name)]
            if len(matches) == 1 and matches[0] not in found:
                found.append(matches[0])
    return found
