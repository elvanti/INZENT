# @bozone/pdf (TASK-078)

pdf-lib 1.17.1 + **패치 고정** @pdf-lib/fontkit 1.1.1로 한글 서브셋 임베드, 보험사 양식 오버레이, PDF·첨부 병합. 브라우저·Node 겸용이라 N28(PDF 생성 위치) 결정과 무관하게 쓴다. 평문 값은 호출자 메모리에서만 다루고 이 모듈은 저장·전송·로깅을 하지 않는다.

## API
- `renderOverlay({ template, font, fields })` → `{ bytes, overflow }`: 양식 PDF 위에 텍스트(어절 단위 줄바꿈·최소 크기까지 축소, 넘치면 `overflow`로 알림 — 조용히 자르지 않음)·체크(벡터 선)·서명 PNG. 좌표는 pt, 왼쪽 아래 원점(pdf-lib 규약).
- `mergePdfs(parts)`, `imagesToPdf([{ type: 'jpg' | 'png', bytes }])`(A4, 비율 유지 축소, JPEG는 재인코딩 없음).
- `wrapText`, `fitText`, `embedKoreanFont`(항상 서브셋), `saveDeterministic`(생성일·Producer 고정 → 같은 입력이면 같은 바이트).

## fontkit 서브셋 버그와 패치 (`src/fontkit.ts`)
- 증상: 서브셋한 한글 폰트에서 글리프 다수가 빠진다("김가나다" → "김  다", 숫자 누락). **텍스트 추출은 정상**이라 렌더 비교로만 잡힌다.
- 원인(이번에 좁힘): 원본 폰트의 글리프 데이터 길이가 홀수(long loca, 패딩 없음 — Noto Sans KR 정적본 24,964개 중 12,512개)이면, fontkit `TTFSubset`이 원본 길이 그대로 이어 붙인 뒤 작은 서브셋에 short loca(오프셋/2)를 써서 이후 오프셋이 어긋난다. 글리프를 2바이트로 패딩해 둔 폰트에서는 재현되지 않는다.
- 우회: 서브셋에 글리프를 넣을 때마다 4바이트 배수로 패딩(PoC 071 그대로). 업스트림 fontkit 2.x는 pdf-lib 1.17.1과 API 비호환(PoC 확인)이라 교체하지 않는다.
- 안전장치(`test/pdf.test.ts`): ① 오버레이에 쓴 모든 글리프 윤곽이 서브셋 폰트에 그대로 있는지(구조 비교), ② golden 렌더 비교(pdf.js + @napi-rs/canvas, 1.5배, 허용 0.05%), ③ 패치 없는 fontkit이면 깨진다는 단언(업스트림이 고쳐지면 이 테스트가 실패 → 패치 제거 검토). 패치를 빼면 ①②가 실패하는 것을 확인했다.
- golden 갱신: `UPDATE_GOLDEN=1 npx vitest run packages/pdf` 후 `test/fixtures/golden-overlay.png`를 **눈으로 확인**하고 커밋.

## 테스트 폰트 (`test/fixtures/`)
- `NotoSansKR-fixture.ttf`(약 90 KB): Noto Sans KR 가변 폰트(google/fonts 커밋 4efc277, SHA-256 `194018e6…1e252`)를 fonttools 4.60.1 `varLib.instancer wght=400`으로 정적화 → 테스트 문구·ASCII만 `pyftsubset` → **`glyf.padding = 0`으로 다시 저장**(원본처럼 홀수 길이 글리프 유지 — 이렇게 해야 버그가 재현된다). SIL OFL 1.1(`OFL.txt`), 테스트 전용.
- 제품용 폰트 배포(크기 2~6 MB, 캐시·KS X 1001 범위 정책)는 이 패키지 범위 밖(N28·071b).

## 검증 기록 (2026-11-19, 이 환경: Android PRoot, Node v22.22.1 arm64)
- Node vs 브라우저: 같은 입력(양식·폰트·필드)으로 esbuild 번들을 헤드리스 Chrome 141.0.7390.37(`--no-sandbox`)에서 실행 → **15,177 B, 바이트 동일**(콘솔 오류 0, 생성 162 ms).
- 50장 병합(`BENCH=1 npx vitest run packages/pdf/test/bench.test.ts`): 청구서 오버레이 1쪽 + 스캔 흉내 JPEG 1240×1754(장당 약 0.4 MB, 합 18.4 MB) 50장 → 51쪽, 3회:

  | 회차 | 시간 | 결과 PDF | RSS | arrayBuffers |
  |---|---|---|---|---|
  | 1 | 543 ms | 18.4 MB | 234 → 277 MB | 21 → 94 MB |
  | 2 | 369 ms | 18.4 MB | 266 → 282 MB | 21 → 94 MB |
  | 3 | 389 ms | 18.4 MB | 267 → 282 MB | 21 → 94 MB |

  JPEG는 통과(재인코딩 없음)라 결과 크기 ≈ 입력 합. 생성 중 버퍼는 입력의 약 4배(입력 + 문서 내 사본 + save 결과)까지 커진다. PNG 스캔 첨부·리사이즈(디코드)·모바일 실기기는 **미측정**(071b).
