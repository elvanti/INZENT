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

## 반박 검토 반영 — 2026-11-24

근거: `review/FN-058-screen_review.md`(PASS 조건부, M2·L3·Info 6). Master 지시로 M1·M2·L1·L2·I1·I6을 반영했다(추천 채택, 사용자 위임). L3·I2·I3·I5는 아래 남은 이슈에 적었고, I4는 문구 제안만 남긴다.

### 변경
- **M1**(`flows.ts` `claimSaveImpact`, `ClaimEdit.tsx` submit)
  - 화면을 열 때 받던 서명 목록 훅(`useListSignaturesQuery`)을 뺐다.
  - 저장할 때 내용(민감 또는 비민감)이 바뀌었으면, 저장 직전에 서명 목록을 `forceRefetch`·`subscribe:false`로 다시 받아 살아 있는 서명 수를 센다. 받는 동안 저장 버튼은 로딩 상태다.
  - 받지 못하면 null로 두고 "서명 상태를 확인하지 못했습니다 — 이미 받은 서명이 있다면 무효가 되어 다시 받아야 합니다" 확인을 띄운다(안전 쪽).
  - 바뀐 것이 없으면 조회하지 않고 바로 저장한다(무효화가 없다).
- **L1**(`model/contentChange.ts` `saveConfirmation`)
  - 확인 문구를 경로별로 나눴다.
    - 서명: 민감 또는 비민감 변경 시 "받은 서명 N건이 무효".
    - 서명 링크: 비민감 변경 시에만(0024) 열린 링크(pending·opened, 만료 전)를 다시 받아 센다. 0건이 아니면 "고객에게 보낸 서명 링크 N건도 취소됩니다", 받지 못하면 "보낸 서명 링크가 있다면 함께 취소됩니다".
    - 민감 값만 바뀐 경로(0023)는 링크를 회수하지 않으므로 링크를 조회하지 않고 문구도 넣지 않는다.
  - 서명이 0건이어도 열린 링크가 있으면 확인을 띄운다. 제목은 "보낸 서명 링크 N건이 취소됩니다"다.
  - 확인 버튼 문구: 서명이 있거나 서명 상태를 모르면 "저장하고 서명 다시 받기", 그 밖에는 "저장".
  - 서명 모드와 관계없이 링크를 조회한다. 서버는 대면 청구의 링크 발급을 막지 않는다.
- **M2**(`flows.ts`, `ClaimEdit.tsx`)
  - (a) 오류 분류
    - `ClaimSensitiveUnreadableError`(code `NO_WRAP`)는 봉투 헤더의 DEK id와 맞는 래핑본이 응답에 없을 때만 던진다. 대조는 decryptEnvelopes와 같은 방식이고, 헤더 읽기용으로 `platform/keystore` `envelopeDekId`를 추가했다.
    - 봉투 헤더를 읽지 못하면 `ClaimSensitiveDecryptError('BAD_ENVELOPE')`를 던진다.
    - IndexedDB·unwrap·복호화 예외는 `ClaimSensitiveDecryptError('DECRYPT_FAILED')`로 던진다. 문구는 "…잠시 뒤 다시 열어 주세요. [DECRYPT_FAILED]"다.
    - 일반 오류는 오류 알림으로 보이고 "민감 항목 열기" 버튼이 그대로 남는다(재시도).
    - 키 파기는 values_enc가 NULL(`hasSensitiveValues:false`)이라 바로 입력 경로로 간다.
  - (b) 열 수 없음 안내에도 [다시 열기]를 남겼다.
  - (c) 재입력 값을 저장할 때 확인을 받는다. 제목은 "저장된 민감 항목을 대체합니다", 본문은 "…다른 기기에서 열 수 있었던 기존 값도 사라지며 되돌릴 수 없습니다"다. 서명·링크 문구와 한 다이얼로그에 합친다.
  - (d) 문구에서 "키를 잃었습니다"를 뺐다. 지금 문구는 "서버에 이 기기 앞으로 암호화된 사본이 없습니다"다.
- **L2**: `startReentry`가 화면 값에서 민감 키를 비운다(`nonSensitiveValues`).
- **I1**: 원 예외는 버리고 분류 코드(`NO_WRAP`·`BAD_ENVELOPE`·`DECRYPT_FAILED`)만 `code`와 문구 끝 `[CODE]`에 남긴다. 원문은 넣지 않는다(테스트로 고정).
- **I6**: 재입력 안내에 [새로 입력 취소]를 넣었다. 누르면 민감 값을 버리고 잠김 안내로 돌아간다.

### 테스트(`front/web/test/claims-sensitive.test.tsx`)
- FN-058 describe를 9건으로 다시 썼다(기존 5건 갱신 + 4건 추가). 파일 전체는 17건이다.
- 기존 5건 갱신
  - 래핑본 없음: "잃었습니다" 없음, [다시 열기] 있음, 재입력 저장 전 대체 확인 → 취소 전 PATCH 0 → 확인 → 대체 암호화.
  - 서명 확인(민감): 링크 문구 없음, signing-links 조회 0.
  - 무변경 저장, 화면 이탈: 변경 없음.
- 새 4건
  - P5: `keystore.forUser().loadDevice` 일시 오류 → `[DECRYPT_FAILED]` 문구, 원문 없음, 새로 입력하기 버튼 없음 → 복구 뒤 다시 열면 복호화된다.
  - P6·I6: 응답 values에 민감 키를 주입해도 재입력 칸은 빈 값이다. 취소하면 잠김으로 돌아가고, 다시 들어가도 빈 값이다. 무입력 저장 시 valuesEnc 0.
  - P3(M1): 서명 목록 응답을 지연시키고, 화면을 연 뒤 서명이 생기게 했다. 응답 전에는 PATCH 0, 응답 뒤 "받은 서명 1건" 확인이 뜬다.
  - P4(M1): 서명·링크 목록이 500이면 "서명 상태를 확인하지 못했습니다" + 링크 문구가 뜨고 PATCH 0.
  - L1: 서명 0건 + 열린 링크 1건(제출·만료 링크는 세지 않음) + 비민감 변경 → "보낸 서명 링크 1건이 취소됩니다" → [저장] → PATCH.
- 서명 확인(비민감) 테스트는 위 P3에 합쳤다.
- T2-1 테스트 "열었지만 민감 값을 바꾸지 않으면…"은 비민감 값(이름)을 바꾸는 흐름이다. 그래서 저장 직전 링크 조회 응답 fixture(`signing-links → []`) 1줄을 추가했다. 단언은 바꾸지 않았다.

### 검증(반영 후)
- `claims-sensitive.test.tsx` 단독: 17/17 통과
- `claims`·`claims-pdf`·`claims-pdf-model`·`routes`·`delivery`·`test/features/**`·`tooling/eslint`(`--maxWorkers=2`): 16파일 285건 통과
- `pnpm --filter @bozone/web typecheck` 통과, eslint(변경 파일) 0, `prettier --check .` 통과
- 운영 빌드 통과, csp-check "통과: 12개 파일"
- **헤드리스**(같은 구성 :18093·:4183)
  - 1차 흐름에 5b 단계를 더했다.
    - `page.route`로 sensitive-values 응답의 wraps를 비워 "이 기기 앞 사본 없음"을 흉내 낸다.
    - 안내와 [다시 열기]가 보인다.
    - 새로 입력하면 빈 칸에서 시작한다.
    - 저장 → "저장된 민감 항목을 대체합니다" 확인(문구 포함) → 저장.
    - route를 해제하고 실제 응답으로 다시 열면 새 값으로 복호화된다(진료 내용은 대체돼 빈 값).
  - 서명 후 수정 확인 "받은 서명 1건이 무효가 됩니다" → 저장 → 서명 무효를 확인했다.
  - 본문이 있는 요청 11건 중 valuesEnc 4건이다. 요청 본문·API 로그에 평문 5종 모두 0, PROBLEMS 0(pageerror·console.error 0, 예상 refresh 401만).
  - 스크린샷 `reentry-confirm.png` 추가
  - 정리: tsx(16366)·server(16448)·preview(16369)를 PID로 종료했다. 두 포트 모두 000이고 chromium 0이다.

## 남은 이슈
- **D-054 후속 L2**: 민감 값만 바꾼 경로(0023)는 열린 서명 링크(pending·opened)를 회수하지 않는다. 확인 문구도 이 경로에서는 링크를 말하지 않는다(실제 동작과 일치). L2를 정리할 때 문구를 같이 바꾼다.
- **검토 L3**(거짓 양성): 비민감 비교는 화면 원값(최신 템플릿 기준)과 서버 정규화 값(저장된 templateId 기준)을 맞댄다. 숫자 형 변환·숨김 항목·템플릿 버전 차이가 있으면, 실제로는 무효화되지 않는데 확인이 뜰 수 있다(안전 쪽). 근본 해결은 PATCH 응답에 무효화·회수 건수를 담아 저장 뒤 사실대로 알리는 것이다(back 보강, 후속).
- **검토 I2**(기존, 범위 밖): 화면의 미성년 여부(`minor`)를 청구에서 불러오지 않는다. 서버는 insured_is_minor를 저장하지 않고 검증 문맥으로만 쓴다. 그래서 수정할 때마다 미성년 조건부 검증이 false로 돌아간다.
- **검토 I3**(기존, 별도 TASK): `SensitiveField`가 `type=password` + `autoComplete='off'`다. Chrome 계열은 off를 무시하고 "비밀번호 저장"을 제안할 수 있어, 민감 값이 비밀번호 관리자로 들어갈 위험이 있다(헤드리스로는 재현할 수 없다).
- **검토 I5**: 지금 템플릿의 민감 필드는 모두 정적 required가 false라, 재입력에서 빈 값 저장이 가능하다. 조건부 필수 민감 필드가 생기면 "아무것도 입력하지 않고 저장하면 그대로 둡니다" 안내가 성립하지 않으니, 그때 문구를 고친다.
- **확인 판정 범위**: 이 화면이 고치는 열만 비교한다. 대상·첨부·당사자 변경은 상세 화면 패널에서 일어나고, 그쪽 확인은 범위 밖이다.
- **재입력 표시 미노출**: 서버가 `sensitive_reentry`를 내려 주지 않는다. 그래서 "재입력 필요"를 미리 표시할 수 없고 열기를 시도해야 알 수 있다(back 변경 필요).
- 처음 preview 시작 때 `--configLoader runner`를 빼 실패했다(프로세스는 즉시 종료). 다시 시작해 검증했다.

## 화면명세 문구 제안(검토 I4, Master가 doc 반영)
- **UI-10**: '민감 항목 안내' → **'민감 항목'**
  - 유형: Text Input(가림)
  - 초기값: '민감 · 이 기기에서 암호화' 배지, 기본 가림 + 보기 토글(10초·포커스 이탈 시 다시 가림)
  - 동작
    - 새 청구는 바로 입력한다.
    - 기존 청구는 "민감 항목 열기"(2단계 인증 + 이 기기 키)로 복호화한 뒤 고친다.
    - 이 기기 앞 사본이 없으면 [다시 열기]·[민감 항목 새로 입력하기](전체 대체, 저장 전 확인)를 제공한다.
  - 예외: 열지 않거나 바꾸지 않으면 다시 보내지 않는다(서명 유지). 담당 설계사가 아니면 '담당 설계사만 열람'이다. 일시 오류는 재시도를 안내한다.
  - API: values_enc(createClaim·updateClaim `valuesEnc`·`dataKey`), GET /v1/claims/{id}/sensitive-values
- **POL-04**: "템플릿에서 민감(sensitive)으로 표시한 항목은 평문으로 저장·전송하지 않는다. 이 기기에서 묶어 한 봉투(claim_values)로 암호화해 담당 설계사 기기 앞으로 래핑하고, 평문은 화면 상태에만 둔다(화면을 떠나면 사라짐). 서명을 받은 뒤 내용(민감 항목 포함)을 바꾸면 저장 전에 서명 무효·열린 서명 링크 회수를 확인받는다(D-054)."
- **POL-01**: "업권별로 게시된 최신 템플릿으로 화면을 그린다. 서버는 청구에 저장된 템플릿(templateId)으로 값을 다시 검증한다(작성 시점에는 최신 게시본과 같다)."
- 기능정의서 FN-058 비고의 "남음: 청구 작성 화면 연결"도 완료로 갱신해야 한다.
