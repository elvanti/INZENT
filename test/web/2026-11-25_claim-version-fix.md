# 청구 화면 구버전 참조 수정분(`ClaimDetail`, `ClaimEdit`, `SignaturesPanel`) 360px 모바일 실점검 (2026-11-25)

## 1. 점검 환경 및 방법
- **대상**: `front/web/src/features/claims/components/ClaimDetail.tsx`(`ClaimDetail`, `SignaturesPanel`), `ClaimEdit.tsx`, `model/templates.ts`, `pages/ClaimDetailPage.tsx` (`@bozone/web` 프로덕션 빌드 `front/web/dist` 기준: `dist/assets/index-D93pth9w.css`, `dist/assets/index-Dv45juPS.js`, `dist/sw.js`)
- **실행 환경**:
  - 로컬 프리뷰 서버: `vite preview --configLoader runner --host 127.0.0.1 --port 4195` (배포 동일 CSP·보안 헤더 포함, 점검 완료 후 종료 확인)
  - 브라우저: 로컬 헤드리스 Chromium (`/root/.cache/ms-playwright/chromium-1194/chrome-linux/chrome`, CDP 연결, 점검 완료 후 종료 확인)
  - 뷰포트: `360×800`, `deviceScaleFactor: 2`, `isMobile: true`, `hasTouch: true`, `prefers-color-scheme: light`, `ko-KR`
  - API 모킹: 브라우저 CDP `Fetch.enable` route intercept(`*/v1/*`)로 `POST /v1/auth/refresh`, `GET /v1/me`, `GET /v1/sensitive-reentries`, `GET/PATCH /v1/claims/:id`, `GET /v1/claims/:id/parties`, `GET /v1/claims/:id/attachments`, `GET/POST /v1/claims/:id/signatures`, `GET /v1/claims/:id/signing-links`, `GET /v1/recipient-keys`, `POST /v1/files`, `PUT /v1/files/:id/content` 모킹 (서명 PNG는 실제 브라우저 WebCrypto HPKE P-256으로 암호화 업로드)

## 2. 종합 결과: **PASS** (경미 여백 개선 제안 1건)

| 점검 항목 | 결과 | 핵심 실측 수치 (`360×800`) |
|---|---|---|
| `ClaimDetail`: `life` `templateVersion: 2` 한글 라벨 노출 | **PASS** | `scrollWidth: 360`, 가로 넘침 0건, `<dl>` 총 19행(v2 필드 15개 포함) 모두 한글 `<dt>` 노출(`rawSnakeKeysInDt: []`), `dt(95.3px)` / `dd(190.7px)`, 열 간격 `8px`, 겹침 0건 |
| `SignaturesPanel`: 서명 암호화 저장 → 다음 미서명 역할 전환 | **PASS** | 초기 `'insured'`(`피보험자`, `김생명`) → 캔버스 서명·암호화 저장 후 `'guardian_father'`(`친권자(부)`)로 자동 전환, 캔버스 초기화, `scrollWidth: 360` |
| `SignaturesPanel`: 전 역할(9개) 서명 완료 안내 | **PASS** | 폼 컨트롤 언마운트, Info Notice `"모든 역할의 서명을 받았습니다."` (`294×44`, `insidePanel: true`), 9개 서명 행(`294×24`) 배지 겹침 0건, `scrollWidth: 360` |
| `ClaimEdit`: 구버전(`life` `templateVersion: 1`) 양식 매칭 | **PASS** | `사고 장소·원인 입력` 노출, v2 전용 `청구 사유`·`청구 범위` 미노출, `scrollWidth: 360`, 가로 넘침 0건 |
| `ClaimEdit`: `409 version_conflict` 입력 유지 + `"최신 값 불러오기"` + 재저장 | **PASS** | `PATCH(v3)`→409 시 입력값 유지, Danger Notice `328×88` 내 버튼 `146.2×44` (`insideNotice: true`, 넘침 0, 상단 간격 `2px`), 클릭 시 최신 `v4` 반영 후 재저장 `PATCH(v4)`→200·상세 이동 |
| 콘솔 / CSP / 네트워크 오류 | **PASS** | JS 오류·경고·미처리 예외·CSP 위반·요청 실패 **0건**, 미모킹 API **0건** (의도적 409 응답 리소스 로그 1건 제외) |

## 3. 시나리오별 상세 실측 수치 (`360×800`)

### 3.1 `ClaimDetail` — `life` `templateVersion: 2` 전용 필드 한글 라벨 및 레이아웃
- 스크린샷: `test/web/claim-ver-01-detail-life-v2.png`
- 뷰포트·문서 폭: `clientWidth: 360`, `docScrollWidth: 360`, `bodyScrollWidth: 360`, 가시 요소 가로 넘침 `0건`, 컨트롤 겹침 `0건`
- 패널 `section[aria-label="청구 정보"]`: `left: 16, right: 344, width: 328, height: 922`
- `<dl>` 19개 행(고정 4행 + `life/v2` 템플릿 값 15행) 전수 실측:
  - 모든 행 `dt`: `left: 33, right: 128.3, width: 95.3` / `dd`: `left: 136.3, right: 327, width: 190.7`, 열 간격 `8px`, `overlap: false`, `ddOverflowX: false`
  - 영문 필드 키 그대로 노출된 `<dt>`: **`0건`** (`rawSnakeKeysInDt: []`)
  - 확인된 `life/v2` 한글 `<dt>` 라벨(15개):
    `청구 사유`, `청구 범위`, `피보험자와 수익자의 관계`, `사고 장소·원인 입력`, `사고(발병)일`, `사고 시각`, `사고 장소`, `사고 원인`, `사고 경위`, `재해 유형`, `타사 실손보험 가입`(`예`), `타사 실손 보험회사`, `타사 실손 가입 건수`, `보상(지급) 안내 수신 방법`, `안내 받을 e-mail`
  - 긴 주소(`서울특별시 강남구 테헤란로 대학병원 앞 횡단보도`, `height: 48px`)·긴 경위문(`height: 72px`)·다중 선택 값(`hospitalization, surgery, medical_expense`, `height: 72px`) 모두 `190.7px` 폭 안에서 줄바꿈되어 가로 넘침 없음
- 하단 `내용 수정` 버튼: `left: 33, right: 327, width: 294, height: 44, fontSize: 16px`

### 3.2 `SignaturesPanel` — 서명 저장 후 다음 미서명 역할 전환 및 전 역할 완료 안내
- 스크린샷:
  - 초기: `test/web/claim-ver-02-sig-initial.png`
  - 1차 저장 직후(다음 역할 자동 전환): `test/web/claim-ver-03-sig-next-role.png`
  - 전 역할 서명 완료: `test/web/claim-ver-04-sig-all-complete.png`
- **초기 상태** (`sigs = []`, `signMode: 'in_person'`, `status: 'draft'`):
  - 패널 `section[aria-labelledby="sig-h"]`: `left: 16, right: 344, width: 328, height: 457.6`
  - `서명하는 사람` `<Select>`: `value: "insured"` (`피보험자`), `left: 33..327, 294×44, fontSize: 16px`
  - `서명자 이름` `<TextField>`: `value: "김생명"` (`claim.insuredName` 동기화), `294×44, fontSize: 16px`
  - 서명 캔버스(`canvas[role="img"]`): `aria-label: "피보험자 서명 칸(비어 있음)"`, `left: 33..327, 294×117.6`
  - `다시 쓰기`(`294×44, disabled: true`), `서명 저장(암호화)`(`294×44, disabled: true`)
- **1차 서명 그리기 및 저장 (`insured` → `guardian_father` 자동 전환)**:
  - 실제 포인터 드래그(10획) 후 `서명 저장(암호화)` 활성화(`disabled: false`) → 클릭 시 WebCrypto HPKE 암호화(`GET /v1/recipient-keys` → `POST /v1/files` → `PUT /v1/files/:id/content` → `POST /v1/claims/:id/signatures`) 및 `GET /signatures` 재조회 정상 수행
  - `받은 서명` 목록 출현: `"피보험자 · 김생명"` + `대면` 배지 (`left: 33..327, 294×24, badgeOverlap: false`)
  - `서명하는 사람` `<Select>`가 이미 서명된 `'insured'`를 옵션에서 제외하고 다음 미서명 역할인 **`'guardian_father'`(`친권자(부)`)로 자동 전환** 확인
  - 서명 캔버스 초기화: `aria-label: "친권자(부) 서명 칸(비어 있음)"` (`padKey` 증가로 리셋), `서명 저장(암호화)` 다시 `disabled: true`
  - `서명 완료로 표시` 보조 버튼 출현 (`294×44, disabled: false`)
  - 레이아웃: `docScrollWidth: 360`, `bodyScrollWidth: 360`, `overflowCount: 0`, `controlOverlaps: []`
- **전 역할(9개) 서명 완료 상태**:
  - 2차 서명 저장으로 `PARTY_ROLE_LABELS` 9개 역할(`피보험자`, `친권자(부)`, `친권자(모)`, `계약자`, `수익자`, `보상 수령인`, `청구인`, `예금주`, `수의사`) 모두 유효 서명 보유 시:
  - `<Select>`, `<TextField>`, `<SignaturePad>`, `서명 저장(암호화)` 모두 언마운트(`null`)
  - 안내 Notice (`tone="info"`, `role="note"`): **`"모든 역할의 서명을 받았습니다."`** — `left: 33, right: 327, width: 294, height: 44, insidePanel: true`
  - `받은 서명` 9행 모두 `left: 33..327, width: 294, height: 24, badgeOverlap: false`
  - `서명 완료로 표시` 버튼: `left: 33..327, width: 294, height: 44`
  - 레이아웃: **`docScrollWidth: 360`, `bodyScrollWidth: 360`, `overflowCount: 0`, `controlOverlaps: []`** (`scrollWidth <= 360` 충족)

### 3.3 `ClaimEdit` — 구버전(`life` `templateVersion: 1`) 양식 매칭 확인
- `/claims/:id/edit` 진입 시 `findTemplate('life', 1)`로 v1 양식이 선택되어 `사고 장소·원인 입력 (필수)`만 렌더링되고, v2 전용 `청구 사유`·`청구 범위` 등은 렌더링되지 않음을 확인 (`docScrollWidth: 360`, `overflowCount: 0`).

### 3.4 `ClaimEdit` — `409 version_conflict` 입력 유지 · `"최신 값 불러오기"` 버튼 · 재저장
- 스크린샷:
  - 409 충돌 직후: `test/web/claim-ver-05-edit-409-conflict.png`
  - `"최신 값 불러오기"` 클릭 후: `test/web/claim-ver-06-edit-after-reload.png`
  - 재저장 완료(상세 이동): `test/web/claim-ver-07-after-resave.png`
- **1차 저장 시도 (`version: 3` → `409 version_conflict`)**:
  - `피보험자 이름`을 `"김생명직접수정"`, `사고 장소`를 `"서울시 서초구 반포대로 직접수정장소"`로 입력 후 `저장`(`328×52`) 클릭 → `PATCH /v1/claims/:id` (`version: 3`) → `409` 응답(`"다른 곳에서 먼저 수정했습니다."`)
  - **입력 유지 확인**: 409 응답 이후에도 `피보험자 이름` = `"김생명직접수정"`, `사고 장소` = `"서울시 서초구 반포대로 직접수정장소"` 그대로 유지됨
- **오류 Notice 및 `"최신 값 불러오기"` 버튼 실측 (`360×800`)**:
  - 가로 넘침 및 겹침: **`docScrollWidth: 360`, `bodyScrollWidth: 360`, `overflowCount: 0`, `controlOverlaps: []`**
  - 오류 Notice (`role="alert"`, `data-tone="danger"`): `left: 16, top: 700, right: 344, bottom: 788, width: 328, height: 88` (`padding: 12px 16px`, `gap: 8px`)
  - 아이콘(`svg`): `left: 32, top: 712, 20×20` / 본문 영역(`.body`): `left: 60, top: 712, right: 328, bottom: 776, width: 268, height: 64`
  - 오류 문구(`"다른 곳에서 먼저 수정했습니다."`): `left: 60, top: 714, right: 245.3, bottom: 730` (`185.3×16px`)
  - `"최신 값 불러오기"` 버튼:
    - 좌표·크기: `left: 60, top: 732, right: 206.2, bottom: 776`, **`width: 146.2px, height: 44px`** (`min-height: 44px >= 44px` 충족, `fontSize: 16px`)
    - Notice 내부 포함 및 잘림: `insideNotice: true`, `clippedX: false`, 본문 좌측(`left: 60`)과 정렬 일치
    - 여백: 하단 `저장` 버튼(`top: 804, 328×52`)과의 간격은 `16px`(`var(--space-4)`)으로 충분하나, Notice 내부 오류 문구(`bottom: 730`)와 버튼(`top: 732`) 사이 상단 간격은 **`2px`** (`marginTop: 0px`, 아래 §4.1 참고)
- **`"최신 값 불러오기"` 클릭 및 재저장 (`version: 4` → `200`)**:
  - 클릭 시 `GET /v1/claims/:id` 재조회 실행 → `피보험자 이름`(`"김생명서버최신"`), `사고 장소`(`"서울시 서초구 서버최신장소"`)가 서버 최신 값으로 갱신되고 오류 Notice 제거(`alertCount: 0`, `docScrollWidth: 360`)
  - 이후 이름을 `"김생명최종저장"`으로 수정 후 `저장` 클릭 → 2차 `PATCH /v1/claims/:id` 본문에 갱신된 **`version: 4`** 전송 확인 → `200` 응답 후 `/claims/:id` 상세 화면(`청구 205번 · 김생명최종저장`)으로 정상 이동 (`docScrollWidth: 360`, `overflowCount: 0`)

### 3.5 보안 헤더 · 콘솔 · CSP · 네트워크
- 프리뷰 서버 응답 헤더 실측: `Content-Security-Policy`(`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`), `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` 정상 적용
- 총 모킹 API 호출: `36건`, 미모킹/예상 외 API 요청: **`0건`**
- 앱 JS `console.error` / `console.warn` / `pageerror` / `securitypolicyviolation`(CSP 위반) / `requestfailed`: **`0건`** (의도적 `409 Conflict` 응답에 대한 브라우저 기본 네트워크 로그 1건 제외)

## 4. 발견 사항

1. **[낮음 · 여백 일관성] `ClaimEdit` 409 오류 Notice 내 `"최신 값 불러오기"` 버튼 상단 간격 밀착 (`2px`)**
   - 위치: `front/web/src/features/claims/components/ClaimEdit.tsx:399-406`
   - 현상: `PartiesPanel.tsx:286-290`에서는 `<div className={styles.noticeAction}>`(`margin-top: var(--space-2)` = `8px`)로 감싸 텍스트–버튼 간격이 `10px`이고 항상 독립 행으로 배치되는 반면, `ClaimEdit.tsx`에서는 `{' '}<Button ...>최신 값 불러오기</Button>` 인라인 배치로 되어 있어 360px에서는 줄바꿈 후 텍스트 하단(`730px`)과 버튼 상단(`732px`) 간격이 **`2px`**로 붙어 보이며, 짧은 오류 문구일 경우 같은 줄 우측에 인라인으로 붙을 수 있음.
   - 제안: `claims.module.css`에 이미 정의된 `styles.noticeAction` 래퍼를 동일하게 적용하면 여백(`10px`)과 줄바꿈 동작이 일관됨. (기능·터치 영역 `44px`·가로 넘침 `0`은 현재도 충족)
2. **[참고 · 기존 동작] `ClaimDetail` 선택형 템플릿 값(`<dd>`) 코드 원문 노출**
   - 위치: `front/web/src/features/claims/components/ClaimDetail.tsx:94, 118`
   - 관찰: `<dt>` 라벨은 이번 수정으로 `life/v2` 전 항목 한글 라벨이 정상 표시되나, `<dd>`의 `valueText`는 `radio`/`multi_select` 항목(`claim_reasons`, `claim_scope`, `beneficiary_relation`, `accident_detail_mode`, `injury_kind`, `notice_methods`)의 옵션 `label` 대신 저장 코드(`hospitalization, surgery, medical_expense`, `all_policies`, `self` 등)를 그대로 출력함(이번 변경 전부터 있던 기존 동작).
3. **[참고] `SignaturesPanel` 역할 `<Select>` 기본 빈 옵션(`"선택"`) 포함**
   - 위치: `front/web/src/features/claims/components/ClaimDetail.tsx:404-409`
   - 관찰: `<Select label="서명하는 사람">`에 `placeholder` 미지정으로 맨 위에 `<option value="">선택</option>`이 함께 렌더링됨. 단, 선택하더라도 `effectiveRole` 계산 및 `useEffect` 동기화로 즉시 첫 미서명 역할로 복귀되어 빈 역할 상태에 빠지지는 않음.

## 5. 산출 스크린샷 (`.gitignore` 대상)
- `test/web/claim-ver-01-detail-life-v2.png` — `ClaimDetail` `life` `templateVersion: 2` 한글 라벨 표시 (`360×800`)
- `test/web/claim-ver-02-sig-initial.png` — `SignaturesPanel` 초기 상태 (`피보험자`, `김생명`)
- `test/web/claim-ver-03-sig-next-role.png` — 1차 서명 저장 후 `'guardian_father'`(`친권자(부)`) 자동 전환 상태
- `test/web/claim-ver-04-sig-all-complete.png` — 전 역할(9개) 서명 완료 안내 (`"모든 역할의 서명을 받았습니다."`)
- `test/web/claim-ver-05-edit-409-conflict.png` — `ClaimEdit` `409 version_conflict` 입력 유지 및 `"최신 값 불러오기"` 버튼 배치
- `test/web/claim-ver-06-edit-after-reload.png` — `"최신 값 불러오기"` 클릭 후 서버 최신 값 반영 및 Notice 해제
- `test/web/claim-ver-07-after-resave.png` — 최신 `version`으로 재저장 성공 후 상세 복귀
