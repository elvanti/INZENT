# FN-058 청구 작성 화면 민감 항목 연결 — 반박 검토 (dd362dd, 기준 ba3e7aa)

판정: **PASS(조건부)**. C·H 없음. M 2건(M1 서명 수 판정 누락 → 모르는 사이 서명 무효, M2 일시 오류를 "키 분실"로 분류해 파괴적 재입력 유도)은 FN-058 완료 표기 전에 반영을 권고한다. 나머지는 L/Info다.
검증: `claims-sensitive.test.tsx` 13/13, `claims.test.tsx`+`routes.test.tsx` 16/16 통과(--maxWorkers=2). 임시 탐침 7건(실행 후 삭제, 작업 트리 변경 0).
범위 확인: diff는 front/web 5파일과 code 보고서뿐이다. back·마이그레이션·characterize·packages/shared 변경 0. 기존 테스트 8건은 그대로이고 5건만 추가됐다(단언 약화 없음).

## 중점별 결과
1. **평문 수명**: 복호화 값은 `values`·`sensOriginal`·`pending`(SaveClaimInput.sensitive.current) React 상태에만 있다. store에 들어가는 것은 thunk 함수뿐이고, RTK 요청은 getClaimSensitiveValues `subscribe:false`, updateClaim/createClaim `track:false`, 본문은 봉투뿐이다. console·URL·storage·로그 사용 0(diff grep). `pending`은 취소 때와 save 시작 때 null로 돌아가고 언마운트되면 사라진다. `key={id ?? 'new'}`로 A→B 이동 때 상태가 이어지지 않는다. 이탈 테스트(DOM·store 0)도 통과했다. `ClaimSensitiveUnreadableError`는 고정 문구이고 원인을 싣지 않는다(cause 없음, catch가 원 오류를 버린다). 평문 누출 경로는 찾지 못했다.
2. **재입력 전체 대체**: 빈 값 저장과 입력 후 지우기 저장 모두 valuesEnc 0이다(setFieldValue가 빈 값이면 키를 지운다. 탐침 P2a·P2b). 새 입력은 owner 기기 전체에 새 DEK로 래핑돼 전체를 대체한다. 같은 테넌트 assistant는 sensitive-values가 404이므로 이 화면의 unreadable 분기에 들어오지 않는다. assistant가 values_enc를 쓸 수 있는 것은 기존 서버 모델(D-055 M1)이고, 이 diff가 늘린 능력은 아니다. commitment·서명 무효화 우회 경로도 없다. values_enc가 바뀌면 0023/0024가 서버에서 무효 처리하고, 화면 판정은 문구에만 영향을 준다. 다만 M2·L2를 참고.
3. **서명 무효 확인(D-054)**: 취소하면 요청 0(테스트로 확인). 민감 변경·비민감 변경·무변경 분기는 맞다. 다만 판정 입력인 `liveSigs`가 불완전하다(M1). 링크 회수는 안내하지 않는다(L1).
4. 무변경 저장은 valuesEnc·recipient-keys 0(sensitiveChange undefined)이다. step-up(ensureStepUp)은 열기 전에 유지되고, SensitiveField 마스킹은 변경 없음이다. 모두 문제 없다.
5. 기존 단언 약화 없음. characterize·back 변경 0.

## 발견

### M1 — 서명 수를 모르거나 낡은 상태에서도 확인 없이 저장 → 사용자가 모르는 사이 서명 무효
- 위치: `front/web/src/features/claims/components/ClaimEdit.tsx:47-48`(liveSigs), `:183`(`id && liveSigs > 0 && changed`).
- 근거: `liveSigs`는 `sigs.data?.items ?? []`로 센다. 그래서 다음 세 경우에 0이 된다.
  - 서명 목록 요청이 아직 끝나지 않았다. 탐침 P3: 응답 지연 + 이름 변경 → 다이얼로그 없이 PATCH 1건.
  - 요청이 실패했다. 탐침 P4: 500 → 다이얼로그 없이 PATCH 1건.
  - 화면을 연 뒤 비대면 링크로 서명이 완료돼 캐시가 낡았다(refetch 없음).

  세 경우 모두 서버(0023/0024)는 서명을 무효로 만들고, 사용자는 그 사실을 모른다. 보고서의 "판정이 틀려도 확인 문구만 영향"은 거짓 양성에만 맞다. 거짓 음성이면 확인 장치 자체가 사라진다.
- 권고:
  - `submit`에서 서명 목록을 `forceRefetch`로 다시 받은 뒤 판정한다.
  - 다시 받지 못하면(로딩·오류) 보수적으로 다이얼로그를 띄우거나("서명 상태를 확인하지 못했습니다 …") 저장을 막는다.
  - 후속으로는 PATCH 응답에 무효화 건수를 담아 저장 뒤 토스트로 알리는 서버 보강도 검토한다.
  - 회귀 테스트로 P3·P4 시나리오를 추가한다.

### M2 — 복호화 단계의 모든 예외를 "열 수 없음(키 분실)"로 분류 + 재시도 버튼 제거 → 일시 오류에서 파괴적 재입력 유도
- 위치: `front/web/src/features/claims/flows.ts:173-180`(catch-all), `ClaimEdit.tsx:124`, `:272-279`(notice 분기에서 "민감 항목 열기" 버튼 사라짐), `:133-137`(startReentry, 확인 없음).
- 근거: `decryptEnvelopes`/`decryptWithDevice`의 예외에는 결정적인 것(래핑본 없음)과 환경·일시적인 것이 섞여 있다. 일시적인 것은 IndexedDB 열기·트랜잭션 실패(`keystore` 66·117·150·228행), 봉투 헤더 파싱 실패, WebCrypto 오류 등이다. 탐침 P5에서 `loadDevice`가 일시 오류를 던지게 하자 다음 결과가 나왔다.
  - "…키를 잃었습니다…새로 입력해 저장해 주세요" 경고가 떴다.
  - [새로 입력하기] 버튼만 남고 재시도 버튼은 사라졌다.

  재입력 저장은 다른 등록 기기가 여전히 열 수 있는 값까지 영구히 대체한다(안내 문구 스스로 "다른 등록 기기에서 고치거나"라고 인정한다). 그런데 저장 시점에 별도 확인이 없다(서명이 없으면 다이얼로그도 없다). 부분 입력이면 나머지 민감 항목은 잃는다. 문구는 원인을 "키를 잃었습니다"로 단정해, 사용자가 멀쩡한 기기를 폐기하는 2차 피해로 이어질 수도 있다. 서버 응답 변조나 assistant의 쓰레기 래핑본(D-055 M1)으로 같은 상황을 일부러 만들 수도 있다. 다만 그 행위자는 원래 values_enc를 바꿀 수 있으므로 새 능력은 아니고, 위험은 사회공학에 있다.
- 권고:
  - (a) "이 기기 앞 래핑본 없음"(wraps에 dekId 일치 없음)만 `ClaimSensitiveUnreadableError`로 분류한다. 그 밖의 예외는 재시도 가능한 일반 오류로 보여 준다(원인 문구 없이 "잠시 뒤 다시 시도"). 필요하면 `reason: 'no_wrap' | 'decrypt_failed'` 정도의 비민감 코드만 싣는다.
  - (b) notice 상태에서도 [다시 열기]를 남긴다.
  - (c) 재입력 값을 저장할 때 "다른 기기에서 열 수 있는 기존 민감 값 전체를 영구히 대체합니다" 확인을 받는다(서명 다이얼로그와 합쳐도 된다).
  - (d) 문구에서 "키를 잃었습니다"라는 단정을 뺀다.

### L1 — 열린 서명 링크 회수를 안내하지 않음(비민감 변경 경로)
- 위치: `ClaimEdit.tsx:183`, `:322`.
- 근거: 0024는 비민감 내용이 바뀌면 살아 있는 서명이 0건이어도 pending·opened 서명 요청을 회수한다. 화면은 서명 수만 세기 때문에, 링크를 보내 둔 청구에서 이름이나 사고일을 고치면 고객 링크가 경고 없이 끊긴다. 민감 값만 바뀐 경로(0023)는 회수하지 않는다(D-054 L2). 경로마다 실제 동작이 다른데 문구는 하나다.
- 권고: 열린 서명 요청 수도 함께 세서 "보낸 서명 링크 N건도 취소됩니다"를 붙인다(비민감 변경일 때만). 아니면 L2 정리 때 함께 처리하도록 남은 이슈에 명시한다(현재 보고서는 민감 경로만 언급한다).

### L2 — 재입력이 화면에 남아 있던 민감 키 값을 그대로 암호화해 대체(안내 문구와 불일치)
- 위치: `ClaimEdit.tsx:133-137`(startReentry가 `values`의 민감 키를 비우지 않는다), `:88`(`c.values`가 그대로 병합된다).
- 근거: 탐침 P6. 서버 응답 `values`에 민감 키(diagnosis)가 섞여 오면 다음 순서로 진행된다.
  1. 재입력 칸에 그 값이 미리 채워진다.
  2. 사용자가 아무것도 입력하지 않고 저장한다.
  3. 그 값이 새 values_enc로 암호화돼 기존 값을 대체한다. 서버로 평문이 가지는 않는다.

  "아무것도 입력하지 않고 저장하면 저장된 값은 그대로 둡니다"와 어긋난다. 정직한 서버는 values에 민감 키를 저장하지 않는다(checkValues 거부). 다만 다음 두 경우에는 이런 응답이 올 수 있다.
  - 응답이 변조된 경우
  - 템플릿이 진화하면서 v1에서 비민감이던 키가 최신본에서 민감이 된 경우(클라이언트는 latestTemplateOf, 서버는 저장된 templateId로 검증)
- 권고: `startReentry`에서 `setValues((cur) => nonSensitiveValues(entry.template, cur))`로 민감 키를 비운다.

### L3 — 거짓 양성 다이얼로그(실제로는 무효화되지 않음)
- 위치: `front/web/src/features/claims/model/contentChange.ts:16`.
- 근거: 비교 대상이 서로 다르다.
  - 화면 쪽: 클라이언트 원값을 최신 템플릿 기준으로 거른 값(`nonSensitiveValues(latest)`)
  - 서버 쪽: 저장된 템플릿으로 정규화한 `saved.values`(validateValues 결과)

  숫자 형 변환, 숨김 항목, 템플릿 버전 차이로 값이 달라 보이면 "무효가 됩니다"가 뜨지만, 서버는 정규화 결과가 같아서 무효화하지 않는다. 안전한 쪽 오류라 L이다.
- 권고: 문구를 "무효가 될 수 있습니다"로 완화하거나, M1의 서버 응답 건수로 사후 확정한다.

### Info
- I1: `ClaimSensitiveUnreadableError`는 원 예외를 통째로 버린다. 평문 노출 측면에서는 옳다. 다만 진단 정보가 0이라 M2(a)처럼 비민감 분류 코드만 남기기를 권한다.
- I2(범위 밖, 기존): 화면의 `minor` 상태를 청구에서 불러오지 않는다. 서버는 insured_is_minor를 저장하지 않고 검증 문맥으로만 쓴다(routes.ts 325·371). 그래서 수정할 때마다 미성년 조건부 검증이 false로 돌아간다. D-054 무효화 대상 열은 아니다.
- I3(범위 밖, 기존): SensitiveField는 `type=password` + `autoComplete='off'`다. Chrome 계열은 password 입력에 대해 off를 무시하고 제출 때 "비밀번호 저장"을 제안할 수 있어, 민감 값이 비밀번호 관리자(동기화)로 들어갈 위험이 있다. 별도 TASK로 확인을 권고한다(헤드리스 E2E로 프롬프트를 재현할 수는 없다).
- I4: 화면명세 '4_화면명세_청구작성'은 다음 셋을 갱신해야 한다(Master).
  - UI-10 "민감 · 암호화 입력 준비 중"
  - POL-04 "입력을 막고 저장 값에서 뺀다"
  - POL-01 "서버도 최신 게시본으로 다시 검증"(실제 서버는 저장된 templateId로 검증한다. 기존 불일치)
- I5: 현재 템플릿은 민감 필드의 정적 required가 모두 false라(탐침), 재입력에서 빈 값 저장이 가능하다. 조건부 필수 민감 필드가 생기면 "아무것도 입력하지 않고 저장" 안내가 성립하지 않으니 그때 문구를 고친다.
- I6: 재입력 모드에서 잠김 상태로 되돌아가는 [취소] 경로가 없다(화면을 떠나야 한다). UX 수준.

## 탐침(임시 파일, 실행 후 삭제)
| # | 내용 | 결과 |
|---|---|---|
| P1 | 템플릿별 민감 필드 required | 전부 false |
| P2a | 재입력 → 무입력 저장 | PATCH 1, valuesEnc 없음(정상) |
| P2b | 재입력 → 입력 후 지우고 저장 | valuesEnc 없음(정상) |
| P3 | 서명 목록 응답 지연 + 비민감 변경 저장 | 다이얼로그 없음, PATCH 1 → M1 |
| P4 | 서명 목록 500 + 비민감 변경 저장 | 다이얼로그 없음, PATCH 1 → M1 |
| P5 | loadDevice 일시 오류 | "키를 잃었습니다" 안내 + 새로 입력 버튼, 재시도 버튼 없음 → M2 |
| P6 | 응답 values에 민감 키 주입 + 재입력 무입력 저장 | 주입 값이 칸에 표시되고 valuesEnc로 대체 저장(평문 전송 0) → L2 |

## 31a5fe2 범위 재검토 (`git diff dd362dd 31a5fe2`)

판정: **PASS**. M1·M2·L1·L2·I1·I6 반영을 확인했다. 새 C/H/M은 없고, 남은 것은 L 1건과 Info뿐이다(후속 TASK로 처리 가능).
검증 범위:
- 테스트: `claims-sensitive.test.tsx`·`claims.test.tsx`·`routes.test.tsx` 3파일 33건 통과(--maxWorkers=2).
- 탐침: 재검토용 임시 탐침 4개 시나리오(Q1~Q4, Q3은 봉투 3종)를 실행 후 삭제했다. 작업 트리 변경 0.

### 앞선 발견의 재현 여부
- **P3(M1)**:
  - 저장 직전 `claimSaveImpact`가 서명 목록을 `forceRefetch`로 다시 받는다. 화면을 연 뒤 생긴 서명도 센다(추가된 테스트).
  - 응답이 오지 않으면(Q1) PATCH 0이고, 저장 버튼은 busy·disabled 상태로 남는다. 조용히 저장되는 경로는 막혔다.
- **P4(M1)**: 목록을 받지 못하면 null로 보고 "서명 상태를 확인하지 못했습니다" 확인을 띄운다. PATCH 0(테스트).
- **P5(M2)**: 키 저장소가 일시 오류를 내면 `[DECRYPT_FAILED]` 재시도 안내만 나온다. 재입력 버튼은 없고, 원 예외 문구는 노출되지 않으며, 다시 열면 복호화된다(테스트).
- **P6(L2)**: startReentry와 cancelReentry가 모두 `nonSensitiveValues`로 민감 키를 비운다. 주입값은 미리 채워지지 않고 valuesEnc도 0이다(테스트).
- **M2(c)**: 재입력 값을 저장하면 "저장된 민감 항목을 대체합니다" 확인이 뜬다. 서명이 함께 있으면 한 다이얼로그에 두 문구가 같이 나오고(Q4), 취소하면 PATCH 0이다.
- **평문**: Q4 흐름 뒤 store에 평문 0, mutations 0이다.

### 중점 확인
- **signing-links 조회**: 서버 `listSigningLinks`는 `permit claim.read` + `deps.db.tenant` RLS를 거친다. `listSignatures`와 같은 권한 범위다. 응답(LinkOut)은 id·roles·status·attempts·시각뿐이고 토큰·연락처·평문은 없다. `SENSITIVE_ENDPOINTS`에 들어 있어 keepUnusedDataFor 0이고, `subscribe:false`로 조회한다. 조회는 비민감 내용이 바뀔 때만 하며(0024 회수 경로와 일치), 민감 값만 바뀌면 조회 0이다(테스트). 문제 없다.
- **envelopeDekId**:
  - keystore 안의 헤더 해석 래퍼일 뿐이라 키 재료가 노출되지 않는다. crypto-core 격리 경계는 그대로다.
  - `readEnvelopeHeader`는 magic·버전·최소 길이·alg를 검사하고 dekId를 고정 오프셋(5..21)에서 읽는다(길이 검사 뒤). 변조 봉투 'AAAA'·'QlpaWg'는 `[BAD_ENVELOPE]`로 분류된다(Q3).
  - NO_WRAP 판정은 decryptEnvelopes와 같은 소문자 비교다. 서버가 wraps를 비워 NO_WRAP을 유도할 수는 있다. 하지만 서버는 원래 데이터를 지울 수 있고, 이제 대체 전에 확인을 받으므로 새 능력이 아니다.
- **기존 T2-1 테스트**: 한 건("열었지만 민감 값을 바꾸지 않으면…")에 `signing-links` 200 응답만 추가됐다. 이 테스트는 비민감 이름을 바꾸므로 새 영향 조회가 필요하다. 응답이 없으면 404 → null → 확인 다이얼로그 때문에 PATCH가 막힌다. 단언 5개는 그대로라 약화가 아니다. FN-058 테스트의 문구 단언 교체("이미 받은 서명은…" → "받은 서명 1건이 무효가 되고…")는 문구 변경에 따른 것이고, 다음 단언이 새로 늘었다.
  - "잃었습니다" 부재
  - "다시 열기" 존재
  - 링크 문구·조회 부재

### 발견
- **L4 — 손상 래핑본(같은 dekId, 쓰레기 내용)이면 재입력 경로가 사라짐**
  - 위치: `flows.ts:228-237`, `ClaimEdit.tsx`(DECRYPT_FAILED는 setError만 하고 재입력 버튼이 없다).
  - 근거(Q2): 래핑본의 wrappedDek를 1바이트 바꾸면 계속 `[DECRYPT_FAILED]` "잠시 뒤 다시"만 나온다. D-055 M1(서명 링크 고객·assistant가 쓰레기 래핑본을 만들 수 있음)이나 실제 키 손상이면 이 기기에서는 영원히 재입력할 수 없다. 모든 기기가 쓰레기 래핑본이면 청구의 민감 값을 고칠 방법이 화면에 없다. 가용성 문제이고 기밀성·무결성 영향은 없다.
  - 권고(후속 가능):
    - DECRYPT_FAILED가 반복되면(예: 같은 화면에서 2회) 보조 안내로 "다른 기기에서도 열리지 않으면 새로 입력" 버튼을 노출한다. 이미 대체 확인이 있으므로 위험이 제한된다.
    - 또는 D053-M3a와 함께 다룬다.
- **I7**: `readClaimSensitiveForDocument`의 commitment 해시 계산(`envelopeBytes(r.valuesEnc)`)이 분류 try 밖에 있다. 그래서 base64url이 아닌 봉투('!!!')는 atob의 원문 "Invalid character"가 그대로 오류로 보인다(Q3). 평문·키 정보는 아니지만 I1의 분류 원칙에서 빠진다. 해시 계산을 BAD_ENVELOPE 분류 안으로 옮기기를 권한다.
- **I8**: 영향 조회에 시간 제한이 없다. 서명 목록이 응답하지 않으면 저장 버튼이 무기한 busy다(Q1, 안전한 쪽). `AbortSignal.timeout` 등으로 끊고 null("확인하지 못함")로 처리하기를 권한다.
- **I9**: 영향 조회와 PATCH 사이에는 TOCTOU가 남는다(그 사이 서명이 완료되는 경우). 또 조회를 기다리는 동안 바꾼 입력은 저장되는 input(제출 시점 스냅숏)에 들어가지 않는다. 서버가 PATCH 응답으로 무효·회수 건수를 돌려주면 둘 다 사후 확정할 수 있다(첫 검토 M1 후속 제안과 같음).
- **I10**: 링크 만료 판정은 클라이언트 시계(`Date.now()`)로 한다. 0024는 만료 여부와 관계없이 pending·opened를 회수하므로, 시계가 틀리면 링크 문구가 빠질 수 있다. 만료된 링크는 원래 쓸 수 없어서 영향은 미미하다.

## 후속 반영(2026-11-24)
- L4·I7: 6056545·38e430a(반박 검토 PASS, `review/FN-057-s3-FN-058-L4_review.md`). I8: 영향 조회 10초 제한·요청 중단 후 null 처리(별도 검토 없음). 남음: I9(PATCH 응답에 무효·회수 건수), I10(클라이언트 시계), L3.
