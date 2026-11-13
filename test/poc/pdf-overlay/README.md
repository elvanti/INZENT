# TASK-071 — pdf-lib 한글 서브셋 + 보험사 PDF 오버레이 PoC

목적: 'PDF 생성 위치(브라우저 vs 서버)' 결정의 입력 데이터. **결정은 하지 않는다.** 표기: **[확인]** = 이 환경에서 실제 실행으로 확인, **[추정]** = 미검증 추론.
환경: macOS arm64, Node v22.14.0, Chrome 157.0.8103.50(헤드리스, 기존 설치본을 puppeteer-core로 구동; 전역 설치 없음), pdf-lib 1.17.1, @pdf-lib/fontkit 1.1.1. 이 폴더는 루트 pnpm 워크스페이스와 무관하며 `npm install --ignore-workspace`로만 설치했다.

## 대체물 고지
- **실제 보험사 양식 PDF는 저장소에 없다.** 칸이 있는 A4 샘플 양식을 `src/core.js buildSampleForm`이 직접 만든다(한글 라벨 포함). 이 양식을 `PDFDocument.load`로 다시 읽어 그 위에 오버레이하므로 "기존 PDF 위 오버레이" 경로는 실제와 같다. 실제 양식은 좌표(`src/fields.js`)를 양식별로 수작업 측정해야 한다 [추정: 60여 사 x 4업권이면 큰 작업].
- 모든 값은 더미(김가나다, 900101-1234567 등). 서명 PNG는 수학식으로 그린 곡선(`scripts/make-assets.mjs`).
- 체크 표시는 폰트 글리프가 아닌 벡터 선(폰트에 체크 글리프가 없어도 동작).

## 실행
```
cd test/poc/pdf-overlay
npm install --ignore-workspace          # package-lock.json 기준
npm run fonts                           # 처음 한 번: 폰트 3종 내려받기·생성(git에는 없음). 파생본에 fonttools 필요: python3 -m venv /tmp/venv && /tmp/venv/bin/pip install fonttools (다른 경로면 VENV=<경로> npm run fonts)
npm run run:node                        # Node 실행 -> out/node-static-*.pdf, out/metrics-node-static.json
npm run run:browser                     # esbuild 번들 + 헤드리스 Chrome 실행 -> out/browser-static-*.pdf
npm run verify                          # 렌더 이미지 비교(golden 대비) + Node/브라우저 바이트 비교
FONT=fonts/NotoSansKR-VF.ttf TAG=vf npm run run:node     # 다른 폰트로 실행
node scripts/diag-subset.mjs            # 서브셋 버그 진단(out/diag-*.pdf)
```
수동 브라우저 절차(헤드리스를 못 쓰는 환경): `npm run build:browser && npm run serve` -> 출력된 URL(기본 http://127.0.0.1:8071/) 접속 -> 자동 실행, 페이지의 JSON과 PDF 링크로 확인. 휴대폰 실측은 같은 LAN에서 `서버PC-IP:8071`로 접속하면 되나 `crypto.subtle` 때문에 https 또는 localhost 필요 [추정: 미시도]. **실기기(iOS Safari·Android Chrome) 실행은 미검증.**

## 산출물 구성
`src/fields.js` 좌표표·더미 / `src/core.js` 공용 오버레이(+서브셋 패치) / `src/bench.js` 공용 측정 / `scripts/run-node.mjs`, `run-browser.mjs`, `verify`=`check-all.mjs`, `render.mjs`, `verify.mjs`(텍스트 추출+렌더), `diag-subset.mjs` / `golden/reference-static-subset.png` 기준 이미지(사람이 눈으로 확인한 렌더) / `index.html` 브라우저 페이지. `out/`, `dist/`, `node_modules/`는 `.gitignore`.

## 폰트 출처·라이선스
- Noto Sans KR (Copyright 2014-2021 Adobe, Reserved Font Name 'Source'), **SIL Open Font License 1.1**. 출처: https://github.com/google/fonts/tree/main/ofl/notosanskr (`NotoSansKR[wght].ttf` 가변 폰트, 10.4 MB). 라이선스 전문 `fonts/OFL.txt`.
- `NotoSansKR-Regular-static.ttf`(6.2 MB): 위 가변 폰트에서 fonttools `varLib.instancer wght=400`으로 만든 파생본(`scripts/make-static-font.sh`). `NotoSansKR-Regular-ksx1001.ttf`(2.1 MB): 정적본에서 ASCII + euc-kr 영역 8,323자만 남긴 사전 서브셋(`scripts/make-ksx1001-font.py`). OFL 파생이므로 OFL 유지, 이름 변경 요건은 배포 전 확인 필요 [확인필요]. Pretendard는 시도하지 않았다.
- 폰트 파일(합계 18 MB)은 git에 넣지 않고(`fonts/*.ttf`는 `.gitignore`, OFL.txt만 커밋) `npm run fonts`(`scripts/fetch-fonts.mjs`)로 받는다. 원본 VF 고정 URL: https://raw.githubusercontent.com/google/fonts/4efc2774c63917927efe769ca845def6bd6debae/ofl/notosanskr/NotoSansKR%5Bwght%5D.ttf (google/fonts 커밋 4efc277 'Noto Sans KR hotfix2'), SHA-256 `194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252`(불일치 시 실패). 파생본 2종은 같은 스크립트가 make 스크립트로 생성하며 fonttools 버전·타임스탬프 때문에 바이트 해시는 재생성마다 달라질 수 있다(크기는 동일).

## 결과

### 1. 한글 확인 (실제 출력)
`npm run verify` 출력 (기준 = golden 이미지, 비교는 pdf.js 렌더 2배율 + pixelmatch):
```
case | diffPixels/total | ratio | expect
node-static-subset-padfix    | 0/2002770    | 0.000% | match -> PASS
browser-static-subset-padfix | 0/2002770    | 0.000% | match -> PASS
node-static-full             | 9114/2002770 | 0.455% | differ (known defect) -> PASS
browser-static-full          | 9114/2002770 | 0.455% | differ (known defect) -> PASS
node-static-subset-plain     | 5212/2002770 | 0.260% | differ (known defect) -> PASS
browser-static-subset-plain  | 5212/2002770 | 0.260% | differ (known defect) -> PASS
bytes node==browser subset-padfix: true (18882 vs 18882)   (full, subset-plain도 동일 true)
```
- [확인] **텍스트 추출만으로는 깨짐을 못 잡는다.** `subset-plain` PDF는 pdf.js 텍스트 추출에서 더미 문자열이 전부 검출(ALL FOUND)되지만 렌더 이미지에는 글리프 다수가 빠져 있다(예: "김가나다" -> "김  다", 숫자 0~5 누락). 렌더 이미지 비교가 필수.
- [확인] `subset-padfix`(우회 적용)는 렌더 이미지를 눈으로 확인했고 한글·숫자·희귀 음절(똠 뷁 쒦)·체크 2개(+미체크 1개)·서명 PNG가 모두 정상.
- 결정적 출력을 위해 생성일·Producer를 고정했고, 그 결과 **Node와 브라우저(Chrome 157) 출력 PDF가 바이트 단위로 동일**하다 [확인].
- 폰트별(Node, subset-padfix): ks(2.1MB 사전 서브셋)는 정상이나 공백 폭이 정적본과 약간 달라 golden과 12,904px 차이(0.64%; 글리프는 모두 정상). 가변 폰트(VF)는 글리프는 정상이나 **기본 인스턴스가 Thin(wght 100)** 으로 얇게 렌더 [확인: 눈으로].

### 2. 측정값 (Node v22.14, M-시리즈 macOS; 5회 반복 중앙값, 생성 시간은 양식 로드+폰트 임베드+텍스트·서명+save 합계)
| 폰트 | 폰트 크기 | 모드 | 결과 PDF | 첫 실행 ms | 중앙값 ms |
|---|---|---|---|---|---|
| 정적 Regular | 6.22 MB | subset(padfix, 정상) | **18,882 B** | 35 | 35 |
| 정적 Regular | 6.22 MB | subset(plain, 글리프 누락) | 18,843 B | 63 | 40 |
| 정적 Regular | 6.22 MB | 전체 임베드 | 3,138,300 B | 327 | 316 |
| 가변 VF | 10.4 MB | subset(padfix) | 18,626 B | 38 | 38 |
| 가변 VF | 10.4 MB | 전체 임베드 | 5,458,119 B | 466 | 466 |
| ks 사전 서브셋 | 2.09 MB | subset(padfix) | 18,859 B | 12 | 14 |
| ks 사전 서브셋 | 2.09 MB | 전체 임베드 | 1,250,544 B | 128 | 114 |

브라우저(헤드리스 Chrome 157, 같은 머신, 정적 Regular): subset(padfix) 첫 35 / 중앙 35 ms, 전체 임베드 첫 301 / 중앙 283 ms, 결과 PDF 크기는 Node와 동일. 폰트 fetch(localhost) 33 ms 별도.
샘플 양식(subset) 자체 7.4 KB.

첨부 50장(1240x1754 JPEG 710 KB x 50, `embedJpg`는 재인코딩 없이 통과):
| 환경 | 생성 시간 | 결과 PDF | 메모리 |
|---|---|---|---|
| Node | 35 ms | 35.5 MB | RSS 256 -> 297 MB, arrayBuffers 11 -> 46 MB, 프로세스 peak RSS 283 MB(전체 실행) |
| Chrome 헤드리스 | 43 ms | 35.5 MB | `performance.memory` JS 힙 83 -> 83 MB: **ArrayBuffer를 세지 않아 이 값으로는 메모리를 판단할 수 없다(측정 무효)** |
주의: 이 시나리오는 JPEG 통과라 가볍다. 스캔 PNG 첨부나 이미지 재압축·리사이즈(캔버스 디코드)는 포함하지 않았다 -> 그 비용은 **미측정**.

### 3. 발견한 제약
1. **[확인] @pdf-lib/fontkit 1.1.1 서브셋 버그(핵심)**: `embedFont(bytes,{subset:true})`로 큰 TrueType 한글 폰트를 서브셋하면 글리프가 다수 누락(텍스트 추출은 정상이라 놓치기 쉬움). 폰트 3종(VF, 정적, 사전 서브셋) 모두 재현. 원인 [추정, 우회로 증상 해소는 확인]: TTFSubset이 글리프 데이터를 원본 길이 그대로 이어 붙이는데 서브셋이 작으면 loca를 short 형식(오프셋/2)으로 써서 홀수 길이 글리프 뒤의 오프셋이 어긋남. 우회: 글리프 버퍼를 4바이트 배수로 패딩(`src/core.js patchFontkit`, 약 12줄, Node·브라우저 동일 동작). 업스트림 `fontkit` 2.x로 교체는 pdf-lib 1.17.1과 API 비호환(`encodeStream` 없음)으로 실패 [확인]. pdf-lib은 사실상 유지보수 정체 [추정].
2. **[확인] 서브셋 효과**: 결과 PDF 5.46 MB(VF)/3.14 MB(정적) -> 약 19 KB. 팩스·메일 전송 용량 측면에서 서브셋은 사실상 필수.
3. **[확인] 폰트 크기**: 한글 폰트 파일 자체가 2~10 MB라 브라우저에서 매번 내려받아야 한다(캐시 가능). 서브셋은 pdf-lib이 **런타임에** 하므로 원본 전체 폰트 로드가 필요. KS X 1001 사전 서브셋(2.1 MB)으로 줄일 수 있으나 범위 밖 음절(예: 쒦)이 빠질 수 있어 이름·주소 입력 검증 정책이 필요하다 [추정: 현대 한글 11,172자 전체를 담으면 약 4~6 MB].
4. **[확인] 폰트 임베드 미서브셋(full) 모드 결함**: pdf.js 렌더에서 공백이 과도하게 넓고 폭 계산이 어긋나 텍스트가 칸을 넘는다(원인 미규명, Chrome 뷰어/Acrobat 확인은 미검증).
5. **[확인] 가변 폰트는 기본 인스턴스가 Thin**: 가변 폰트를 직접 쓰지 말고 정적 인스턴스로 만들어 쓸 것.
6. **[확인] 줄바꿈은 직접 구현**: pdf-lib은 자동 줄바꿈이 없다(`wrap`은 글자 단위). 한글 어절 단위 줄바꿈, 긴 텍스트 축소 등은 별도 구현 필요 [추정].
7. **[확인] 대형 PDF 크기**: 50장 JPEG 첨부 PDF는 35.5 MB. pdf-lib은 문서 전체를 메모리에 두고 `save()`가 Uint8Array 한 덩어리를 만든다(스트리밍 아님) [확인: 구조상, 코드 읽음].
8. **[추정/미검증] 모바일 메모리**: iOS Safari·저가 Android WebView 탭의 메모리 한도에서 35 MB급 PDF + 원본 이미지 50장(디코드 시 장당 1240x1754x4 = 약 8.7 MB, 합 약 430 MB) 처리가 가능한지는 이 환경에서 측정하지 못했다. 실기기 측정 필요.
9. 기타 [추정]: 암호화된 첨부 복호 후 메모리 보관(AGENTS/스코프 문서의 "메모리 처리" 원칙)은 브라우저에서도 구현 가능하나 GC로 평문 폐기 시점 제어가 어렵다.

### 4. 'PDF를 브라우저에서 생성해도 되는가' — 근거 정리(결정 아님)
기술적으로 가능하다는 근거: 같은 코드가 Node와 Chrome에서 **바이트 동일** PDF를 만든다 [확인]; 한글 서브셋 시 약 19 KB, 생성 35 ms(데스크톱, 헤드리스) [확인]; 서명 PNG·체크·좌표 오버레이 동작 [확인]; 키·평문이 서버를 거치지 않는 구조에 부합.
불확실·위험: (a) fontkit 서브셋 버그 우회를 우리가 유지해야 함(pdf-lib 의존 고정, 업그레이드 시 회귀 테스트 필수, golden 이미지 비교가 그 장치); (b) 모바일 실기기·저사양 메모리·스캔 PNG 50장 처리 미측정; (c) 한글 폰트 2~10 MB 전송과 캐시 정책; (d) 보험사별 양식 좌표 수작업과 양식 개정 대응은 위치와 무관하게 필요; (e) 이 PoC는 팩스 업로드 단계(평문이 어차피 서버/벤더를 통과하는지, SPECS/scope §9 D-003)를 다루지 않는다 — 그 판단과 별개로 결정되어야 함.
이 PoC가 답하지 못한 것: 실기기 성능, 실제 보험사 양식, PNG 스캔 첨부, Acrobat/iOS 뷰어에서의 표시.
