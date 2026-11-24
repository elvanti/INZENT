# FN-058 — 청구 작성 화면(SCR-CLM-002) 민감 항목 values_enc 연결

T2-1(`code/D053-T2-1.md`)이 만든 `saveClaim`·`readClaimSensitiveValues` thunk와 위자드 입력·열기를 바탕으로, 화면에 남은 세 가지를 연결했다.
- 복호화 불가 안내와 재입력
- 서명 무효 확인(D-054)
- 화면 이탈 시 평문 제거

back·마이그레이션·characterize·`packages/shared`는 바꾸지 않았다.

## 변경 파일
- `front/web/src/features/claims/flows.ts`
  - `ClaimSensitiveUnreadableError`를 추가했다.
  - `readClaimSensitiveForDocument`의 복호화 단계(이 기기 래핑본 없음, unwrap·복호화 실패, 이 기기 키 없음)만 감싸서 이 오류를 던진다.
  - 서버 응답 오류(404·mfa_required·device_required)는 그대로 전달한다.
  - PDF 흐름에서는 문구만 "이 기기에서 저장된 민감 항목을 열 수 없습니다."로 바뀐다.
- 신규 `front/web/src/features/claims/model/contentChange.ts`(UI 비의존)
  - `claimContentChanged(content, saved)`: signMode·insuredCustomerId·insuredName·accidentType·accidentDate·values(키 정렬 JSON)를 비교한다.
- `front/web/src/features/claims/components/ClaimEdit.tsx`
  - **복호화 불가**: 열기에서 `ClaimSensitiveUnreadableError`가 나면 경고를 띄운다. 경고 문구는 "이 기기에서 저장된 민감 항목을 열 수 없습니다(…). 이 값을 열 수 있는 다른 등록 기기에서 고치거나, 새로 입력해 저장해 주세요."이고 [민감 항목 새로 입력하기] 버튼이 함께 나온다.
  - 새로 입력하기를 누르면 원본을 `{}`로 두고 입력을 연다. 이때 "새로 입력한 값이 저장된 민감 항목 전체를 대체합니다. 아무것도 입력하지 않고 저장하면 저장된 값은 그대로 둡니다."를 안내한다. 빈 값으로 저장하면 `sensitiveChange`가 undefined를 돌려주므로 아무것도 보내지 않는다.
  - 잠긴 필드 문구도 같은 상황에 맞췄다.
  - 기기 없음·TOTP 없음, 담당자 아님(404), mfa_required는 T2-1의 기존 공통 흐름 그대로다.
  - **서명 무효 확인(D-054)**
    - 수정 화면은 `useListSignaturesQuery`로 살아 있는(invalidatedAt 없는) 서명 수를 센다.
    - 저장할 때 서명이 1건 이상이고, 민감 값이 바뀌었거나(`sensitiveChange !== undefined`) 비민감 내용이 바뀌었으면 Dialog를 띄운다.
      - 제목: "받은 서명 N건이 무효가 됩니다"
      - 본문: "서명한 뒤 청구 내용(민감 항목 포함)을 바꾸면 이미 받은 서명은 무효가 되어 다시 받아야 합니다. 저장할까요?"
      - 버튼: [취소] / [저장하고 서명 다시 받기]
    - 취소하면 요청을 보내지 않는다. 바뀐 것이 없으면 확인 없이 저장하고, 민감 값도 다시 보내지 않는다.
  - `submit`은 입력 구성과 판정만 하고, 요청은 `save(input)`으로 분리했다.
- `front/web/src/pages/ClaimEditPage.tsx`: `<ClaimEdit key={id ?? 'new'} …/>`
  - 같은 라우트 요소 안에서 청구가 바뀌어도(/claims/A/edit → B, /new) 이전 화면 상태(복호화 평문)를 다시 쓰지 않는다.
- `front/web/test/claims-sensitive.test.tsx`: FN-058 describe 5건을 추가했다(기존 8건은 그대로, 총 13건).

## 결정(추천 채택)
- **복호화 불가 판정은 클라이언트에서 한다**(서버 변경 없음). 재입력 표시(`app.sensitive_reentry`)를 내려 주는 API가 없다. 기기 키 파기(0018)는 values_enc를 NULL로 만들어 `hasSensitiveValues:false` → 바로 입력 경로로 간다. D-055 건너뛰기 뒤의 새 기기는 래핑본이 없어 복호화 단계에서 실패한다. 그래서 "응답은 정상인데 이 기기에서 못 푼다"를 화면의 판정 기준으로 삼았다.
- **재입력은 전체 대체로 한다**(봉투가 청구당 1개라서다. 일부 필드만 바꾸면 못 연 다른 필드를 보존할 수 없다). 빈 값 저장은 기존 암호문을 유지한다(덮어써서 잃지 않게).
- **확인은 민감 값과 비민감 내용 변경 모두에 띄운다.** D-054에 따라 비민감 변경도 서명을 무효로 만든다. 민감 값에만 확인을 띄우면 문구가 사실과 어긋난다. 판정이 틀려도(예: 서버 정규화로 오탐) 확인 문구만 영향받고 서버 동작은 같다.
- **화면 이탈 시 메모리 제거는 상태 소멸로 처리한다.** 평문은 컴포넌트 `useState`에만 있고, RTK 요청은 `track:false`·`subscribe:false`·`keepUnusedDataFor 0`이다. 라우트 key를 붙여 다른 청구로 상태가 이어지지 않게 했다. 마스킹과 보기 토글은 기존 `SensitiveField`가 맡는다(기본 password, 10초·blur에 다시 가림).
- 자동 채움(FN-043)과 충돌하지 않는다. 위자드는 민감 값을 화면 상태로만 받고 `saveClaim` 암호화 경로로만 내보낸다. prefill 코드는 바꾸지 않았다.

## 검증(실행 결과)
- `front/web/test/claims-sensitive.test.tsx` 단독: **13/13 통과**. 새 5건:
  1. 래핑본 없음 → 안내. 아무것도 하지 않고 저장하면 valuesEnc 0. 새로 입력하면 대체 암호화(복호화 결과 `{diagnosis: DIAG2}`). 본문·store에 평문 0.
  2. 살아 있는 서명 1건(+무효 1건): 민감 변경 → "받은 서명 1건이 무효가 됩니다" → 취소하면 PATCH 0 → 확인하면 암호화 PATCH. 본문에 평문 0.
  3. 서명이 있어도 바뀐 것이 없으면 확인 없이 PATCH. valuesEnc·recipient-keys 0(재전송 0).
  4. 비민감 내용만 바꿔도 확인이 뜨고 PATCH 0.
  5. 화면 이탈(상단 '청구') 뒤 DOM·store에 평문 0.
- `npx vitest run front/web --maxWorkers=2`: 24파일 216건 통과. 부하로 `customers.test.tsx` 워커 시작이 타임아웃(Failed to start forks worker)됐다. 이 파일과 `tooling/eslint`를 단독으로 다시 돌려 3파일 142건 통과했다. 합계 front/web 25파일 전부 통과.
- `pnpm --filter @bozone/web typecheck` 통과, eslint(변경 파일) 0건, `prettier --check .` 통과.
- `pnpm --filter @bozone/web build` 통과. `node tooling/csp-check/check.mjs front/web/dist front/web/security-headers.json` 결과: "CSP·서드파티 검사 통과: 12개 파일".
- **헤드리스 E2E**
  - 구성: PGlite dev API :18093(BZ_DEV_SEED) + 운영 빌드 `vite preview --configLoader runner` :4183 + Chromium 1194 `--no-sandbox`
  - 흐름
    1. 가입·TOTP
    2. 로그인
    3. 첫 기기 등록
    4. 펫 청구 작성: 진단명이 기본 가림(type=password)인지 확인
    5. 저장
    6. 수정 화면에서 열기 → 진단명·진료 내용 복호화 일치
    7. 진단명 수정 → 저장(확인 없음) → 다시 열어 새 값
    8. 대면 서명 1건
    9. 수정 화면에서 진단명 변경 → 확인 다이얼로그 → 저장 → 상세의 살아 있는 서명 0(무효)
    10. 다시 열어 새 값
    11. 상단 '청구'로 이탈 → DOM에 평문 0
    12. 360px에서 가로 넘침 없음
  - 결과: 본문이 있는 요청 10건 중 valuesEnc 3건, 요청 본문·API 로그에 평문 4종 모두 0, PROBLEMS 0(pageerror·console.error 0). 예상된 것은 로그인 전 refresh 401(리소스 로그 1 + 응답 1)뿐이다.
  - 스크립트: `/tmp/claude-0/-root-workspace/046b6960-78eb-45f9-a039-ec86379c0e62/scratchpad/e2e/run.mts`
  - 스크린샷: 같은 폴더의 `edit-decrypted.png`, `confirm-dialog.png`
  - 정리: tsx(16066)·server(16152)·vite preview(19220)를 PID로 종료했다. 18093·4183은 응답 000이고 chromium 프로세스는 0이다.

## 남은 이슈
- **D-054 후속 L2**: 민감 값만 바꾼 경로(0023)는 열린 서명 링크(pending·opened)를 회수하지 않는다. 확인 문구는 서명만 말한다. 링크 회수 안내는 L2와 함께 다룬다.
- **확인 판정 범위**: 이 화면이 고치는 열만 비교한다. 대상·첨부·당사자 변경은 다른 패널(상세)에서 일어나는데, 그쪽 확인은 범위 밖이다.
- **재입력 표시 미노출**: 서버가 `sensitive_reentry`를 내려 주지 않는다. 그래서 "재입력 필요" 배지를 미리 보여 줄 수 없고, 열기를 시도해야 알 수 있다. 미리 보여 주려면 API에 필드를 추가해야 한다(back 변경).
- **화면명세 갱신 필요**(Master): '4_화면명세_청구작성'의 UI-10 "민감 · 암호화 입력 준비 중"과 POL-04 "암호화 입력이 연결되기 전까지는 입력을 막고"가 현재 구현과 다르다. 기능정의서 FN-058 비고의 "남음: 청구 작성 화면 연결"도 갱신해야 한다.
- 처음 preview 시작 때 `--configLoader runner`를 빼 실패했다(프로세스는 즉시 종료). 다시 시작해 검증했다.
