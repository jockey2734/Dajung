"""Build the hanja-only Noto Sans KR files the PDF export embeds (운하 2027-01-01).

PDF 내보내기가 넣는 한자 전용 Noto Sans KR 파일을 만든다 (운하 2027-01-01).

Noto Sans KR ships as one variable font. This takes its weight 400 and 700
instances, keeps only the Han characters, and gives the result its own name, so the
repository carries two small static files instead of deriving them on every start
(about seven seconds each). Pretendard is not touched here: its name is reserved
under its licence, so the repository keeps those files exactly as downloaded.

Noto Sans KR은 가변 글꼴 하나로 나온다. 여기서 굵기 400과 700을 뽑고 한자만 남긴 뒤
이름을 따로 붙인다. 그래서 저장소에는 작은 고정 글꼴 둘만 있고, 시작할 때마다 다시
만들지 않는다(글꼴 하나에 7초쯤 걸린다). Pretendard는 여기서 건드리지 않는다. 라이선스상
이름이 예약돼 있어서 저장소에는 내려받은 그대로 둔다.

Usage / 쓰는 법:
    uv run python scripts/build_pdf_fonts.py "<path to NotoSansKR[wght].ttf>"

The source file comes from https://github.com/google/fonts/tree/main/ofl/notosanskr
원본 파일은 위 주소에서 받는다.
"""

from __future__ import annotations

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

from api.app.export_pdf import HAN_RANGES

OUT = Path(__file__).resolve().parent.parent / "api" / "app" / "fonts"
FAMILY = "Noto Sans KR Han"
WEIGHTS = ((400, "Regular"), (700, "Bold"))


def _rename(font: TTFont, style: str) -> None:
    """Name the derived file as its own family, so nobody takes it for the full font.

    만든 파일에 따로 family 이름을 붙인다. 온전한 글꼴로 오해하지 않게 한다.
    """
    postscript = f"NotoSansKRHan-{style}"
    values = {1: FAMILY, 2: style, 3: postscript, 4: f"{FAMILY} {style}", 6: postscript}
    names = font["name"]
    names.names = [record for record in names.names if record.nameID not in (16, 17, 21, 22, 25)]
    for record in names.names:
        if record.nameID in values:
            record.string = values[record.nameID]
    bold = style == "Bold"
    selection = font["OS/2"].fsSelection & ~0x61
    font["OS/2"].fsSelection = selection | (0x20 if bold else 0x40)
    font["head"].macStyle = 1 if bold else 0


def build(source: Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = [code for first, last in HAN_RANGES for code in range(first, last + 1)]
    for weight, style in WEIGHTS:
        font = TTFont(source)
        instancer.instantiateVariableFont(font, {"wght": weight}, inplace=True)
        options = subset.Options()
        options.layout_features = []
        options.hinting = False
        options.notdef_outline = True
        options.name_IDs = ["*"]
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=wanted)
        subsetter.subset(font)
        _rename(font, style)
        target = OUT / f"NotoSansKR-Han-{style}.ttf"
        font.save(target)
        print(
            f"{target.name}: {target.stat().st_size / 1e6:.2f} MB, {len(font.getBestCmap())} chars"
        )


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    build(Path(sys.argv[1]))
