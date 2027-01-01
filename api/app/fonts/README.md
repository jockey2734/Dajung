# Fonts of the PDF export

The PDF export (`api/app/export_pdf.py`) draws text in Pretendard and Han characters,
which Pretendard does not have, in Noto Sans KR (운하 2027-01-01). The files are kept
here so that a PDF looks the same on every machine and nothing is downloaded at run
time. Only the glyphs a PDF uses are embedded in it.

| File | What it is | sha256 |
|---|---|---|
| `Pretendard-Regular.ttf` | Pretendard 1.309, as published | `6d0af5258997aec7354a6e340fc2325ba321c410ca48b3af858c8c3d6e92a324` |
| `Pretendard-Bold.ttf` | Pretendard 1.309, as published | `c16b88c670d23e83fa1170c954cbc4822d3b8dad3c3cde15d798a94b43d97985` |
| `NotoSansKR-Han-Regular.ttf` | Noto Sans KR weight 400, Han characters only | `81a36fd4e9ed748e7a8b5d1462c244472386a61cf07c4f02ea162a3eeaf35196` |
| `NotoSansKR-Han-Bold.ttf` | Noto Sans KR weight 700, Han characters only | `1873ec55001d363c774eb5aeb82bba582db006907ac4cc0e2ddb0dd3d19db57e` |
| `Pretendard-LICENSE.txt` | Licence of Pretendard | |
| `NotoSansKR-OFL.txt` | Licence of Noto Sans KR | |

## Where they come from

- Pretendard: <https://github.com/orioncactus/pretendard>, the files under
  `packages/pretendard/dist/public/static/alternative/`. The licence reserves the
  name "Pretendard", so the two files are kept byte for byte as downloaded; a test
  checks the sha256 above.
- Noto Sans KR: <https://github.com/google/fonts/tree/main/ofl/notosanskr>, the
  variable font `NotoSansKR[wght].ttf`
  (sha256 `194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252`).
  `scripts/build_pdf_fonts.py` takes its weight 400 and 700, keeps the characters in
  `HAN_RANGES`, and names the result "Noto Sans KR Han". The licence reserves the
  name "Source", which the new name does not use.

Both fonts are under the SIL Open Font License 1.1, which allows bundling them with
software and embedding them in documents.

## Making the Noto files again

```
uv run python scripts/build_pdf_fonts.py "<path to NotoSansKR[wght].ttf>"
```

---

# PDF 내보내기의 글꼴

PDF 내보내기(`api/app/export_pdf.py`)는 글을 Pretendard로 그리고, Pretendard에 없는
한자는 Noto Sans KR로 그린다 (운하 2027-01-01). 어느 컴퓨터에서 만들어도 PDF가 똑같이
보이고 실행 중에 아무것도 내려받지 않도록 파일을 여기에 둔다. PDF에는 그 PDF가 쓴
글자만 들어간다.

| 파일 | 내용 | sha256 |
|---|---|---|
| `Pretendard-Regular.ttf` | Pretendard 1.309, 배포된 그대로 | `6d0af5258997aec7354a6e340fc2325ba321c410ca48b3af858c8c3d6e92a324` |
| `Pretendard-Bold.ttf` | Pretendard 1.309, 배포된 그대로 | `c16b88c670d23e83fa1170c954cbc4822d3b8dad3c3cde15d798a94b43d97985` |
| `NotoSansKR-Han-Regular.ttf` | Noto Sans KR 굵기 400, 한자만 | `81a36fd4e9ed748e7a8b5d1462c244472386a61cf07c4f02ea162a3eeaf35196` |
| `NotoSansKR-Han-Bold.ttf` | Noto Sans KR 굵기 700, 한자만 | `1873ec55001d363c774eb5aeb82bba582db006907ac4cc0e2ddb0dd3d19db57e` |
| `Pretendard-LICENSE.txt` | Pretendard 라이선스 | |
| `NotoSansKR-OFL.txt` | Noto Sans KR 라이선스 | |

## 출처

- Pretendard: <https://github.com/orioncactus/pretendard>의
  `packages/pretendard/dist/public/static/alternative/` 아래 파일. 라이선스가
  "Pretendard"라는 이름을 예약해 두었으므로 두 파일은 내려받은 그대로 둔다. 테스트가 위
  sha256을 확인한다.
- Noto Sans KR: <https://github.com/google/fonts/tree/main/ofl/notosanskr>의 가변 글꼴
  `NotoSansKR[wght].ttf`
  (sha256 `194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252`).
  `scripts/build_pdf_fonts.py`가 굵기 400과 700을 뽑아 `HAN_RANGES`의 글자만 남기고
  "Noto Sans KR Han"이라는 이름을 붙인다. 라이선스가 예약한 이름은 "Source"이고, 새
  이름에는 그 말이 없다.

두 글꼴 모두 SIL Open Font License 1.1을 따른다. 이 라이선스는 소프트웨어에 같이 넣는
것과 문서에 넣는 것을 허용한다.

## Noto 파일을 다시 만들기

```
uv run python scripts/build_pdf_fonts.py "<NotoSansKR[wght].ttf 경로>"
```
