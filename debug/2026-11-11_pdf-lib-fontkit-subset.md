# pdf-lib 한글 서브셋 글리프 누락 (TASK-071)

- 증상: `embedFont(bytes,{subset:true})` 결과 PDF에서 텍스트 추출은 정상이나 렌더 시 다수 글리프 누락(예: "김가나다"->"김  다").
- 재현: `cd test/poc/pdf-overlay && node scripts/diag-subset.mjs` 후 `out/diag-ks-plain.pdf` 렌더(`node scripts/render.mjs`). 폰트 3종 모두 재현.
- 원인: @pdf-lib/fontkit 1.1.1 TTFSubset이 글리프 길이 그대로 연결 + short loca 사용 -> 홀수 길이 글리프 이후 오프셋 어긋남 [추정, 패딩 우회로 해소 확인].
- 수정(PoC 범위): `src/core.js patchFontkit` 글리프 4바이트 패딩.
- 회귀 테스트: `npm run verify`(golden 이미지 픽셀 비교, plain은 "차이 있음", padfix는 0px). 결과는 test/poc/pdf-overlay/README.md.
