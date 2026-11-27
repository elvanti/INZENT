# 청구서 칸 좌표 잡기 (form-layout)

보험사 청구서 PDF 위 어디에 무슨 값을 찍을지(`data/claim-forms/<업권>/<보험사 code>/v1.json`, 스키마 `SeedClaimFormLayoutSchema`)를 잡는 도구. 루트 pnpm 워크스페이스와 무관한 독립 프로젝트다.

```
npm install
node scripts/extract.mjs <pdf> [쪽] [정규식]          # 글자 조각과 위치(pt). 칸 이름(성명·주민번호…) 찾기
node scripts/render.mjs <pdf> <쪽> out/a.png [layout.json|-] [x0,y0,x1,y1]   # 격자 + 배치 칸(빨간 상자) 미리보기
```

- 원본 PDF는 `data/claim-forms/_base/general/<보험사>.pdf`(사용자 Google Drive, 커밋하지 않음 — 제3자 저작물·대용량). 배치 파일의 `basePdf.key`는 `<보험사 code>/general.pdf`, `sha256`으로 같은 파일인지 확인한다.
- 좌표: pt, 쪽 왼쪽 아래 원점(`front/pdf` `renderOverlay` 규약), `page`는 1부터. 텍스트 `y`는 글자 기준선, `w`는 칸 너비(넘치면 줄이거나 넘침 보고).
- 글자 레이어가 없는 스캔 양식은 `render.mjs` 격자 이미지로 잰다.

## 값 이름(source)

- `field.<key>`: 청구 템플릿 필드(`data/claim-templates/<업권>/v<N>.json`). 검증이 템플릿에 있는지 본다.
- `party.<역할>.<항목>`: 역할은 템플릿 `parties`(insured·contractor·beneficiary·guardian_father·guardian_mother). 항목은 아래로 쓴다(아직 렌더러가 없어 여기서 정함):
  `name` 성명 · `rrn` 주민등록번호 · `birth_sex` 생년월일-성별(900101-1) · `phone` 휴대폰 · `address` 주소 · `email` · `job` 직업/직무 ·
  `bank_name` 은행 · `account_number` 계좌번호 · `account_holder` 예금주 · `signature` 서명(kind signature) ·
  `birth` 생년월일(YYYY.MM.DD) · `birth_year`·`birth_month`·`birth_day` 년·월·일 칸이 나뉜 생년월일 · `rrn_front` 주민번호 앞 6자리(뒷자리가 양식에 인쇄된 경우).
- 날짜 필드는 `field.<key>.year`·`.month`·`.day` 로 년·월·일 칸에 나눠 찍을 수 있다(검증: 날짜 필드에만).
- `check` 칸: `value`가 있으면 값이 같을 때, 없으면 값이 있을 때 표시. boolean 필드는 `"true"`/`"false"`.

## 지금 못 찍는 칸 (값 출처가 없음)

- 사고일시·진단명·병원명·치료형태(입원/통원)·사고유형(질병/상해/교통) 체크: 손해보험 템플릿에 필드가 없다(청구 고정 컬럼·contextKeys 는 배치 source 로 쓸 수 없음).
- 작성일자·동의일자: 날짜 값 출처가 없다.
- 이런 칸은 스키마에 `claim.<컬럼>` 같은 출처를 더하거나 템플릿 필드를 늘린 뒤 채운다(osqtr 판단 필요).

## 진행

명세는 `specs/<code>.txt`(`node scripts/make.mjs specs/<code>.txt` 로 JSON 생성), 현대해상만 JSON 을 직접 썼다. 사용자 Drive 양식의 개인정보 동의 '동의함'은 이미 표시돼 있어 배치하지 않는다(서명·성명만).

| 보험사 | 업권 | 배치한 쪽 | 상태 |
|---|---|---|---|
| 현대해상 | non_life | 1 청구서 · 2~5 동의서 머리·서명 | draft, 미리보기 확인 |
| DB손해보험 | non_life | 1 · 5 서명 | draft, 미리보기 확인 |
| KB손해보험 | non_life | 1 · 4 서명 | draft, 미리보기 확인 |
| 메리츠화재 | non_life | 1 · 4 서명 | draft, 미리보기 확인 |
| 흥국화재 | non_life | 1 · 4·5 서명 | draft, 미리보기 확인 |
| 하나손해보험 | non_life | 1 · 5 서명 | draft, 미리보기 확인 |
| NH농협손해보험 | non_life | 1 · 5 서명 | draft, 미리보기 확인 |
| 카카오페이손해보험 | non_life | 1 · 4 서명 | draft, 미리보기 확인 |
| 캐롯손해보험 | non_life | 1 · 3 서명 | draft, 미리보기 확인 |
| 한화손해보험 | non_life | 1 · 3 서명(캐롯과 같은 양식) | draft, 미리보기 확인 |
| 신한EZ손해보험 | non_life | 1 · 5 서명(쪽 540x780pt) | draft, 미리보기 확인 |
| AIG손해보험 | non_life | 1(스캔) · 5·6 서명(글자 정보 없는 글꼴) | draft, 미리보기 확인 |
| 라이나손해보험 | non_life | 1 · 4 서명 | draft, 미리보기 확인 |
| 예별손해보험 | non_life | 1 · 5 서명 | draft, 미리보기 확인 |
| 롯데손해보험 | non_life | 1(스캔) · 5·6 서명 | draft, 미리보기 확인 |
| 삼성화재 | non_life | 1 · 5·6 서명 | draft, 미리보기 확인 |

| 생명 24곳(공제 5곳 포함) | life(templateVersion 2) | 청구서 + 동의서 서명 쪽 | draft, 미리보기 확인 — 아래 목록 |

생명: 교보·삼성생명·신한라이프·KB라이프·NH농협생명·DB생명·흥국생명(쪽 2550x3561)·하나생명·KDB생명·ABL생명·메트라이프·미래에셋생명·iM라이프·처브라이프·라이나생명·동양생명·푸본현대생명·AIA생명(스캔)·한화생명(스캔).
공제(생명·손해 겸 공통 양식이라 life 에 둠, 손해 업권 배치는 같은 좌표로 복사하면 됨): 우체국보험·수협·신협(스캔)·MG새마을금고·The·K.
IBK연금보험은 청구서 없음(청구 대상 아님).

치과치료확인서(업권 dental, 템플릿 dental/v1, 2026-11-27): 원본 `data/claim-forms/_base/dental/<보험사>.pdf`, 키 `<code>/dental.pdf`, 명세 `specs/dental/<code>.txt`.
32곳 배치: 환자명·주민번호(또는 생년월일)·초진일·발병원인, 결손 치아번호(영구치·유치 체크), 틀니·브릿지·임플란트 장착(있는 양식). 치과 병(의)원·담당의사 확인란은 치과 발급 서류로 대체해 배치하지 않는다(2026-11-27).
`scripts/dental-auto.mjs` 가 글자 위치로 치아번호·환자등록번호·환자 연락처를 명세 끝 "자동" 구역에 덧붙인다(다시 돌리면 그 구역만 새로 씀). 그림·스캔 치식(현대해상·흥국생명·신한EZ·AIG·DB손해·미래에셋)과 장착 칸은 명세의 "손으로" 구역.
KB손해는 결손 치식표가 없다(아래 참조 목록만). 세부 치료 내역(treatments 반복 행)은 표(kind table) 배치로 32곳 모두: `scripts/dental-tables.mjs` 의 표 정의(구역별 match·줄 y·칸 x·dy)를 v1.json 에 덮어쓴다.
순서: dental-specs → dental-extra → dental-auto → make.mjs → dental-tables.mjs(make 를 다시 돌리면 표가 지워지므로 마지막에 다시 실행). 줄 위치는 `scripts/rows.mjs`(같은 줄 글자 묶음), 스캔(AIG·DB손해·미래에셋)은 격자 이미지로 잼.
"치료일(장착일)" 한 칸 양식은 end_date, 라이나생명 크라운/치수 줄은 치수완료일 ← start_date·장착일 ← end_date. 한글 글꼴이 없는 양식(메리츠·롯데·신한EZ)은 미리보기 글자가 네모로 보여도 위치는 같다.
스캔: AIG·DB손해·미래에셋(격자로 잼). 현대해상은 6쪽, 한화손해는 초진일·원인 칸이 없어 성명·주민번호만. 캐롯·라이나손해는 보험사 목록에서 빠져 제외.

- `scripts/pdf.mjs`: 한글 CID 글꼴(삼성화재·하나생명·DB생명·푸본현대 등)은 pdf.js 에 cMap 경로를 **파일 경로**로 줘야 그려지고 추출된다(URL 로 주면 한글 폴더 이름이 퍼센트 인코딩돼 못 읽음).
- `scripts/sheet.mjs`: 여러 쪽을 작게 한 장에 모아 서명 칸이 있는 쪽을 찾는다.
- 진짜 스캔(글자 없음): AIG 1쪽·롯데·AIA생명·한화생명·신협, 수협·MG 2쪽 이후.
