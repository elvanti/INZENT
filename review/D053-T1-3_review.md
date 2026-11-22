# D-053 T1-3 반박 검토 — 기기·분실 화면 + keystore enroll (FN-056·057·059)

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용). 일자: 2026-11-22~23
- 대상(미커밋): `code/D053-T1-3.md` 목록 전부 — `front/web/src/platform/keystore/enroll/**`, `features/{devices,key-loss}/**`, `features/security/**`(TotpRequired·device.ts·SecurityPanel·index), `pages/{Device*,KeyLoss*}Page.tsx`, `app/{routes,AppLayout}.tsx`, `platform/api/sensitive.ts`, `front/web/test/features/{devices,key-loss}/**`, `back/api/src/modules/devices/routes.ts`(R1), `back/api/test/devices-first-session.test.ts`
- 범위 밖(같은 트리, 스테이징 금지): `tooling/form-layout/`, `data/claim-forms/`, `plan/log/2026-11-22_master-session.md`
- 기준: D-053(N25·N29·N31, G1~G5), D-024, AGENTS §8, `code/D053-T1-1.md`(T1-3 클라이언트 단계), `review/D053-T1-1_review.md`(재검토 R3·R5), `review/D053-T1-2_review.md`(재검토 R1·Info), `docs/api/{devices,key-loss}.md`, ARCHITECTURE §4·§5, crypto-core 공개 API

## 판정: **FAIL** (차단 1건: M1)

M1은 coder 문서의 결정 1("살아 있는 키를 덮지 않는다")이 실패 경로에서 깨지는 문제다. 실제 back과 브라우저로 재현했다. 결과는 되돌릴 수 없는 키 손실이다. 수정 범위는 작다. 나머지는 권장 사항(M2·Low·Info)이다.

## 실행 검증

| 항목 | 결과 |
|---|---|
| `npx vitest run front/web back/api/test/devices-first-session.test.ts back/api/test/device-enrollment.test.ts --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2` | **23파일 · 172건 통과, EXIT 0** |
| `pnpm --filter @bozone/web typecheck` / `@bozone/api typecheck` | 0 / 0 |
| `npx eslint front/web back/api/src/modules/devices back/api/test/devices-first-session.test.ts tooling/eslint` | 0건 |
| prettier --check(변경·신규 파일) | 통과 |
| `pnpm --filter @bozone/web build` | 통과 |
| 기존 테스트 단언 변경 | 0. 수정된 기존 테스트 파일이 없다(G3) |
| legacy allowlist·eslint 설정 변경 | 0 |
| A4 위반 | 없음(eslint boundaries 통과) |
| A1 위반 | 없음. 다른 feature는 `../../security`·`../../auth` index로만 import한다 |

**헤드리스 변형 공격**
- 구성: 실제 back(`BZ_DEV_PGLITE=1` tsx :18089), 운영 빌드 `vite preview`(:4179, CSP, `/v1` 프록시), Chromium `--no-sandbox`. coder의 `run.mts`를 바탕으로 Playwright `route`로 서버 응답을 변조했다.
- 스크립트는 스크래치에 만들었고 실행 뒤 삭제했다.

| # | 공격 | 결과 |
|---|---|---|
| S1b | verify 응답의 `newDevice.publicKey`만 공격자 키로 바꿈 | **차단**. 로컬 재계산 지문이 서버 지문과 달라 "서버가 보낸 새 기기 지문이 공개키와 맞지 않습니다"로 중단했고, confirm은 보내지 않았다 |
| S1a | verify 응답의 공개키와 지문을 함께 바꿈 | 승인 화면에 공격자 지문이 표시되어 B 화면과 다르다(사람이 탐지할 수 있다). 체크 전에는 승인 버튼이 비활성이다. 체크하고 승인하면 confirm이 로컬 지문을 보내고, 정직한 서버가 409 `fingerprint_mismatch`로 거부한다 |
| S2 | 정상 confirm 뒤 재래핑 목록의 `newDevice.publicKey`를 바꿈 | **차단**. 재래핑 POST 0건이고 "새 기기의 키가 확인한 지문과 다릅니다"가 표시됐다 |
| S3 | S2 직후 `?e=`로 재개할 때 서버가 공격자 공개키를 줌 | 재대조 화면에 **공격자 지문**이 표시된다. 사람이 대조 없이 체크하면 재래핑본이 공격자 키로 만들어진다. 캡처한 래핑본을 공격자 개인키로 풀어 **진료 메모 원문을 복호화했다**(→ M2) |
| S4 | 이 브라우저에 active 키가 있고 세션은 미연결인 상태에서 `/devices/*/use` 네트워크 실패 → `/security/devices/add` | "Failed to fetch"와 함께 등록 요청 폼이 열린다. 누르면 **active 키의 키스토어 행이 새 pending 키로 덮어써진다**. 서버에서는 OLD가 active, NEW가 pending이다(→ M1) |

- 부수 관찰: pending 키를 같은 행에 두므로 앱을 로드할 때마다 `bindLocalDevice`가 `/devices/<pending>/use` → 404를 내고 console.error 1건이 생긴다(→ L3).
- 프로세스 정리: tsx server(27112 외 부모 4개)와 vite preview(28372 외 부모 3개)를 실제 PID로 종료했다. 18089·4179는 응답 000이고 관련 프로세스는 0개다. coordinator가 알려 준 이전 preview(7544·7542·7469·7467)도 이 검토자가 띄운 것이라 같은 방식으로 종료했다. `front/web/dist`는 다시 빌드됐다(gitignore 대상).

## 항목별 확인(공격 관점 ①~⑧)

**① challenge 열기·증명(문맥 분리, DEK 폐기, 0 소거): 통과**
- `openApproverChallenge`(`enroll/crypto.ts:95-132`)는 unwrap 문맥 `{tenantId: enrollmentId, dataKeyId}`와 봉투 `fieldTypeId 255`를 쓴다(T1-1 R 검토의 문맥 분리와 같다).
- 서버가 실제 DEK 래핑본을 challenge로 위장하면(enrollmentId = 실제 tenantId) unwrap은 성공할 수 있다. 그러나 AAD `bz1|…|255` 봉투는 DEK 보유자만 만들 수 있으므로 decrypt가 실패하고, DEK는 `finally`에서 폐기된다. 복호화 오라클은 없다.
- 연 바이트는 `fill(0)` 처리된다. 길이가 32가 아니면 거부한다.

**G5(비밀 잔존): 통과**
- 코드·challenge·증명·재래핑본이 오가는 mutation은 모두 `track:false`다. `listEnrollmentRewrap`·`getDeviceEnrollment`는 `keepUnusedDataFor:0`이다.
- 테스트 `expectStoreClean`이 직렬화한 store에 코드·증명·봉투·래핑본이 없음을 단언한다.
- localStorage·sessionStorage·console·`dangerouslySetInnerHTML`은 쓰지 않는다(grep 0).
- 증명은 React 화면 상태에만 있고 confirm 뒤 버린다.

**② 지문 대조 UI(R5): 부분 통과**
- 통과한 점: 승인·요청 양쪽이 서버 지문을 신뢰하지 않고 공개키로 다시 계산한다(`flows.ts:112-116`, `crypto.ts:76`). 체크박스 게이트가 있고, 재개 때 다시 대조한다.
- 한계: 체크박스는 "대조했다"는 자기 신고다. R5(공격자 코드 입력 유도)에서는 두 화면이 모두 공격자 기기라 지문이 일치하므로 지문 대조가 방어하지 못한다(→ L1).

**③ 재래핑 공개키 고정: 첫 진행은 통과, 재개는 사람 의존(M2)**
- 페이지마다 지문을 비교하고, 다르면 올리지 않는다(S2).
- `page.newDevice.id`·`enrollmentId`가 바뀌어도 막지 않지만, 이것은 래핑 문맥 불일치에 의한 DoS일 뿐 유출은 아니다(Info).

**④ 요청 측 키스토어: FAIL(M1)**

**⑤ 메일 링크: 통과**
- 토큰은 back 메일이 `#token=`으로 보내고(`key-loss/service.ts:91·130`), 화면은 fragment에서만 읽는다. fragment는 서버 로그와 Referer에 실리지 않는다.
- 자동 제출이 없다(버튼으로만 보낸다).
- CSRF: declare·cancel-by-token은 본문 토큰만 쓰고 쿠키 인증이 없다. 세션 취소는 Bearer다. CSRF 표면이 없다.
- `PublicOnly`는 로그인 상태여도 리다이렉트하지 않아, 같은 브라우저에서 메일을 열어도 동작한다.

**⑥ XSS 오라클: 통과**
- label·platform·서버 문구는 모두 React 텍스트 노드다. 지문은 `data-` 속성이다. HTML 싱크가 없다.

**⑦ R1 401 매핑: 통과**
- `bind device: session not found`(0012:52)는 401 `unauthorized`로 바뀌고 트랜잭션은 롤백된다.
- 테스트 2건이 첫 기기(기기 행 0)와 파기 뒤 재시작(세대 그대로)을 고정한다. 클라이언트는 401 → refresh 실패 → 로그인 화면으로 간다.

**⑧ 회귀: 통과**
- 기존 단언 변경 0, allowlist 0, A4 위반 0.
- 새 엔드포인트는 생성물 `enhanceEndpoints`로 정의했다. ARCHITECTURE §5 "생성 코드가 생기면 enhanceEndpoints"와 맞는다.

## 지적

### Medium

**M1 (차단). 실패·경합 경로에서 요청 측이 active 기기 키를 덮어쓴다 — 되돌릴 수 없는 키 손실**
- 위치
  - `features/devices/components/EnrollRequestView.tsx:59-62`: 상태 확인이나 `linkEnrolledDevice`가 실패하면 `start`로 간다.
  - `:112-119`: submit 직전에 다시 확인하지 않는다.
  - `:182-184`: 대기 중 "새 코드로 다시 요청"을 누를 때도 다시 확인하지 않는다.
  - `platform/keystore/enroll/crypto.ts:78`: 무조건 `keystore.save`(같은 userId 행)한다.
- 재현(S4, 실제 back): 첫 기기 등록 → 쿠키 삭제 → `/use` 네트워크 실패 상태로 재로그인(세션 미연결) → `/security/devices/add` → "Failed to fetch" + 등록 요청 폼 → 등록 요청 → IndexedDB 행의 deviceId가 바뀐다. 서버에는 OLD active가 그대로 있다.
- 영향: 그 브라우저의 active 개인키를 영구히 잃는다. 그 기기가 유일한 active 기기였다면 새 요청을 승인할 기기가 없다. 그러면 분실 선언(24h 뒤 파기)만 남아 데이터가 파괴된다.
- 경합 변형: 대기 화면(재로드 뒤 ticket 없음, 3초 폴링)에서 승인 기기가 활성화를 마친 직후 "새 코드로 다시 요청"을 누르면, 방금 active가 된 키를 덮는다.
- 수정 제안(최소)
  1. 상태 확인·연결이 실패하면 `start`로 가지 말고 오류와 "다시 확인" 버튼만 보인다.
  2. `requestEnrollment`(또는 `enrollThisDevice` 호출 직전)에서 `localDeviceStatus()`를 다시 부른다. 로컬 키가 서버에서 `active`면 덮어쓰기를 거부하고 연결을 안내한다. 확인 자체가 실패해도 거부한다(fail-closed).
  3. 회귀 테스트: "로컬 active + 목록/연결 실패 → 등록 요청 버튼 없음", "submit 직전 active로 바뀜 → 키스토어 행 유지".
- 근본안(후속, G1): pending 키를 별도 행(예: `${userId}:pending`)에 두고 활성화를 확인한 뒤 승격한다. `keystore/index.ts` 변경이 필요하다.

**M2 (권장, T1-4 전까지). 재개 시 공개키 고정이 사람의 재대조에만 의존한다**
- 위치: `EnrollApproveView.tsx:72-98`, `flows.ts:188-201`.
- 재현(S3): 재개 때 서버(또는 응답을 변조하는 중간자)가 공격자 공개키를 주면 화면에 공격자 지문이 뜬다. 사용자가 이미 한 번 대조했다고 생각하고 체크하면 재래핑본이 공격자 키로 올라가고, 공격자가 원문을 복호화한다(실측).
- 첫 승인 때도 사람 대조가 마지막 방어선이기는 하다. 그러나 재개는 "이미 확인했다"는 안심이 큰 두 번째 창이다.
- 수정 제안: confirm에 성공하면 확인한 지문(공개값, 비밀 아님)을 `sessionStorage`나 키스토어 메타에 `enrollmentId` 키로 남긴다. 재개 때는 그 값과 **자동 비교**해 다르면 중단하고, 값이 없을 때만(다른 탭·기기) 사람 재대조로 대신한다. 재개 화면 문구도 "새 기기 화면을 지금 다시 열어 대조"로 강하게 바꾼다.

### Low

**L1. R5 완화 문구가 코드 단계에만 있다**
- 위치: `EnrollApproveView.tsx:229-232`(코드 단계) / `:248-254`(지문 단계).
- 사회공학에서는 지문이 일치하므로, 마지막 관문(지문 단계)에서 "그 새 기기를 지금 직접 들고 있지 않다면 승인하지 마세요"를 다시 보여 줘야 한다.
- 요청 시각과 플랫폼도 함께 보이길 권한다.
- 지문 강제를 강화하려면 새 기기 화면의 마지막 1~2묶음을 직접 입력하게 하는 방안도 있다(선택).

**L2. 지문 불일치(재래핑 중) 뒤에도 "이어서 진행"을 권한다**
- 위치: `EnrollApproveView.tsx:142-147, 287-293`.
- S2에서 경고 아래 "남은 키부터 이어서 옮깁니다"와 버튼이 나왔다. 지문 불일치는 끝난 상태로 보고 `stopped` + "등록 취소(대기 기기 폐기)"로 보내야 한다(오류 분류 code `client`와 문구로 구분하거나 전용 Error 클래스를 쓴다).

**L3. pending 키가 같은 행에 있어 앱을 로드할 때마다 `/devices/<pending>/use` 404와 console.error가 난다**
- 위치: `features/auth/flow.ts:11-25`(기존). T1-3의 저장 결정 때문에 새로 생기는 경로다.
- E2E의 "console.error 0"은 B를 다시 로드하지 않아서 나온 결과다.
- 수정: M1 근본안(별도 행), 또는 lookup이 pending을 거르게 한다.

**L4. 재개 진입점이 주소에만 있다**
- 위치: `EnrollApproveView.tsx:267-269`.
- "화면을 닫아도 나중에 이 화면에서 이어 갈 수 있습니다"라고 안내하지만, 실제로는 `?e=`가 있는 주소로만 이어 갈 수 있다. `RequireAuth`가 `from: location.pathname`만 보존해서 재로그인하면 `?e=`도 사라진다. 기기 목록에도 재개 링크가 없다.
- 수정: 문구를 고치거나, M2의 저장값(enrollmentId, 비밀 아님)으로 "진행 중인 승인 이어 가기" 링크를 보인다.

**L5. 범용 HTTP 복구 도우미의 위치**
- 위치: `enroll/rewrap.ts:217-273`.
- `withRecovery`·`httpErrorOf`·`RecoveryStop`이 키스토어 모듈에 있다. 그래서 `features/key-loss/flows.ts:19`가 재시도 하나 때문에 `platform/keystore/enroll`을 import한다. `platform/api`로 옮기길 권한다(구조만 바꾸는 것이며 동작은 같다).

### Info
- `runRewrap`은 페이지 사이에 `newDevice.id`·`enrollmentId`가 일정한지 검사하지 않는다. 바뀌면 래핑 문맥이 어긋나 DoS가 될 뿐 유출은 아니다. 함께 고정하면 오류가 더 명확해진다.
- `KeyLossLinkView.tsx:84`의 `tokenOf`는 `features/auth/flow.ts:66` `fragmentToken`과 같다. auth index로 export해 재사용하면 된다.
- `devices/model/errors.ts`에 지문 포맷·라벨이 섞여 있다. 파일 이름과 내용이 맞지 않는다.
- `listEnrollmentRewrap` 결과는 `keepUnusedDataFor:0`이라도 1 매크로태스크 동안 store에 남는다. 래핑본은 개인키 없이는 쓸모가 없다(기존 민감 엔드포인트와 같은 수준).
- 개발 모드 Redux DevTools에서는 track:false mutation의 `meta.arg`(코드·증명)가 액션 로그에 보인다. 운영 빌드에는 DevTools가 없다(store.ts:25).
- `docs/api/devices.md`에 R1(세션 폐기 401) 변경 이력이 없다(coder 문서와 같은 판단).
- 등록이 만료돼도 기기 행이 pending으로 남으면, 재로드 뒤 대기 화면이 3초 폴링을 계속한다. 서버 만료 처리를 확인하길 권한다.

## 수정 요청 요약
1. **(필수) M1**: 상태 확인·연결 실패 시 등록 폼을 열지 않는다. 요청 직전에 로컬 키의 서버 상태를 다시 확인해 active면 거부한다(fail-closed). 회귀 테스트 2건을 추가한다. 고친 뒤 재검토는 M1만 본다.
2. (권장) M2: 확인한 지문을 enrollmentId별로 고정해 재개 때 자동 비교한다. L1·L2 문구와 흐름을 정리한다.
3. (후속 후보, T1-4 안건) pending 키 별도 행(M1 근본안, L3 해소), 재개 진입점(L4), 복구 도우미 이동(L5).

## 재검토 — 2026-11-23

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용). 근거: `code/D053-T1-3.md` "반박 검토 반영 — 2026-11-23"과 현재 미커밋 트리
- 범위
  - M1: 폼 차단, 요청 직전 재조회, keystore `pending:<userId>` 별도 행과 `promotePending`. G1 핵심인 `platform/keystore/index.ts` 변경을 포함한다
  - L3
  - M2: `approval:<userId>:<enrollmentId>` 고정과 재개 자동 대조
  - L1·L2·L4·L5(`platform/api/recovery.ts`)

### 판정: **PASS** (차단 이슈 없음, 새 지적은 Low 1·Info)

### 실행 검증

| 항목 | 결과 |
|---|---|
| `npx vitest run front/web back/api/test/devices-first-session.test.ts back/api/test/device-enrollment.test.ts --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2` | **23파일 · 185건 통과, EXIT 0** |
| web·api typecheck | 0 |
| eslint(front/web·devices·R1 테스트·tooling/eslint) | 0 |
| prettier(platform·devices·key-loss·security·auth index·새 테스트) | 통과 |
| web build | 통과 |
| 기존 테스트 파일 수정(front/web/test·characterize) | 0 |
| allowlist 변경 | 0 |

**헤드리스 재현**
- 구성: 실제 back(PGlite :18089), 운영 빌드 preview(:4179, `/v1` 프록시), Chromium `--no-sandbox`, `serviceWorkers:'block'`. A 앞 DEK 2개를 node로 넣었다.

| # | 재현 | 결과 |
|---|---|---|
| 요청 | B가 등록 요청 | B 키스토어에 `pending:U` 행만 생기고 사용 중 슬롯은 없다 |
| L3 | B를 재로드 | 대기 화면과 지문이 복원된다. `/use` 404·console.error는 0이다 |
| confirm | A가 confirm(첫 재래핑 POST만 500 주입) | A 키스토어에 `approval:U:U` 행이 생긴다(공개값) |
| S3′ | 재개 때 서버가 공격자 공개키를 줌 | **자동 대조로 중단**. 재래핑 POST 0, 체크박스 0, "이어서" 버튼 0 |
| S3″ | 재개 때 같은 공개키에 `newDevice.id`만 바꿈 | 중단, POST 0 |
| 정상 재개 | 기록과 일치 | 체크박스 없이 "이어서 진행" → 활성화. B는 대기 행이 사용 중 행으로 승격되어 연결된다. A의 approval 행은 정리된다 |
| **S4** | 사용 중 키 + 쿠키 삭제 + `/use` 차단 상태로 재로그인 → 추가 요청 화면 | 등록 요청 폼 0, "다시 확인"만 보인다. 키스토어 행은 **전후 동일**하다 |
| S4b | 위 상태에서 `GET /v1/devices`까지 차단하고 "다시 확인" | 폼 0 |
| 복구 | 차단을 풀고 "다시 확인" | 연결된다. 행은 끝까지 동일하다 |

- 나머지 브라우저 오류는 모두 일부러 넣은 것이다(500 1건, 차단한 요청의 `net::ERR_FAILED`).
- 프로세스 정리: tsx server 17876·17856·17855·17814와 부모 셸 17782, vite preview 17892·17891·17786과 부모 셸 17783을 실제 PID로 종료했다. 18089·4179는 응답 000이고 관련 프로세스는 0개다. 재현 스크립트(scratchpad/rv3)는 삭제했다.

### 항목별 확인
- **① active 키가 덮이거나 사라지는 경로: 없음(M1 해결).**
  - 근본 원인 제거: 요청(`enrollThisDevice` → `savePending`)·취소·만료(`forgetPending`)는 대기 행만 쓴다. 사용 중 슬롯을 바꾸는 곳은 `promotePending`(`keystore/index.ts:168`)과 첫 기기 등록뿐이다. 첫 기기 등록은 살아 있는 세대가 있으면 서버가 409로 거부하므로 저장에 도달하지 않는다.
  - 경로별
    - 실패: 확인·연결이 실패하면 `error` 단계로 가고 폼을 열지 않는다(S4·S4b 실측).
    - 경합(요청 직전): `requestEnrollment`(`flows.ts:84`)가 다시 조회해 main active·대기 active·조회 실패면 요청하지 않는다(fail-closed).
    - 다중 탭: `forgetPending(userId, deviceId)`가 조건부라 다른 탭이 새로 만든 대기 키를 지우지 않는다. 두 탭이 동시에 승격하면 `promotePending` 비교에서 둘째가 거부된다.
    - 만료·취소: 대기 행만 지운다.
  - 남은 경합(Info): 아래 R2.
- **② `promotePending` 원자성과 조건: 통과(서버 위조는 수용 가능한 잔여).**
  - 원자성: 한 readwrite 트랜잭션에서 main 비교 → pending 일치 확인 → put·delete를 한다. 실패하면 `abort`로 되돌린다(`index.ts:93-110`·`168-190`).
  - 서버가 거짓으로 "옛 키 active 아님"이라고 답하면 승격이 일어나 이 브라우저의 옛 키를 잃는다. 다만 그 능력은 악의적 서버가 이미 가진 것(래핑본·암호문 삭제)과 같은 가용성 파괴다. 승격은 키를 어디에도 보내지 않으므로 기밀성 영향은 없다.
  - 정직한 서버: `GET /devices`는 그 사용자의 기기 행을 제한 없이 모두 준다(`devices/routes.ts:177-178`). 그래서 `status null`은 실제로 없다는 뜻이다. 폐기된 기기는 서버에서 래핑본이 지워져 옛 키의 가치가 없다.
- **③ 행 격리: 통과.**
  - 행 키는 사용 중 `<uuid>`, 대기 `pending:<uuid>`, 승인 `approval:<uuid>:<eid>`다. 형태가 달라 충돌하지 않는다.
  - `listApprovals`는 `approval:<uuid>:` 접두 범위만 읽는다. 다른 사용자와 섞이지 않음은 단위 테스트가 고정한다.
  - 테넌트: 기기 키는 사용자 단위이고(D-024) tenant와 무관하다. approval에는 공개값(기기 id·지문)만 있다.
- **④ keystore 호환: 통과.**
  - DB 버전(1)·store·keyPath가 그대로라 마이그레이션이 필요 없다. 기존 사용자 행은 그대로 사용 중 슬롯으로 읽힌다.
  - `load`·`save`·`forget`·`forUser`의 의미가 바뀌지 않았다.
  - store 전체를 `getAll`하는 기존 코드는 없다(grep). 그래서 새 행이 기존 경로에 섞이지 않는다.
  - 예전 빌드로 되돌려도 새 행은 무시될 뿐이다.
  - 로그인 연결(`localDeviceId` → `load`)은 사용 중 슬롯만 본다(L3).
- **⑤ 새 회귀: 없음.**
  - 185건 통과, 기존 테스트 파일 수정 0, allowlist 0.
  - L5 이동 뒤 key-loss는 keystore/enroll을 import하지 않는다(grep 0).
  - M2·L1·L2·L4 반영을 확인했다.
    - M2: 재개 때 기록과 id·지문을 모두 비교한다(`EnrollApproveView.tsx:96`). 다르면 `stopped`로 가고, 등록 취소 대상은 서버 값이 아니라 기록의 `newDeviceId`다.
    - L2: `FingerprintMismatch`이면 "이어서 진행"을 숨긴다.
    - L1: 지문 단계에 사기 경고가 있다.
    - L4: 기기 목록에 재개 링크가 있다.
  - `runRewrap`은 이제 `newDevice.id`도 고정한다.

### 새 지적 (비차단)
- **R1 (Low). 코드 만료를 클라이언트 시계로 판정해 서버 기기를 폐기한다**
  - 위치: `EnrollRequestView.tsx:116`(`Date.now() > Date.parse(expiresAt)` → `revokeOnServer:true`).
  - 단말 시계가 10분 이상 빠르면 막 만든 대기 기기를 스스로 폐기한다. 본인 등록만 끊기는 DoS이고 보안 영향은 없다.
  - 수정 제안: 여유를 둔다(예: +2분). 또는 서버 시각(응답 `Date` 헤더나 서버의 만료 표시)을 기준으로 한다.
- **R2 (Info). "새 코드로 다시 요청" 직전 재조회와 승인 기기의 활성화가 같은 순간에 겹치는 경우**
  - 방금 active가 된 **대기 행**(사용 중 슬롯 아님)이 새 대기 키로 덮일 수 있다.
  - 데이터 손실은 없다. 승인 기기가 키를 그대로 갖고 있고, 서버에 연결되지 않은 active 기기 1대가 상한(3대) 한 칸을 차지할 뿐이며 목록에서 폐기하면 된다.
  - 승격 대상이 아니므로 M1 범주가 아니다.
- **Info.** 다른 곳에서 끝난 등록의 approval 행(공개값)은 재개 링크를 누를 때까지 남는다(code 문서에 적힌 그대로).
- **Info.** 1차 검토의 나머지 Info(rewrap 캐시 1틱, 개발 모드 DevTools의 meta.arg, docs R1 이력)는 그대로이며 비차단이다.

### 수정 요청 요약
- 필수 없음. 커밋할 수 있다.
- R1은 다음 커밋이나 T1-4 전에 여유 시간 또는 서버 시각 기준으로 바꾸길 권한다.
- 커밋할 때 범위 밖인 `tooling/form-layout/`·`data/claim-forms/`·`plan/log`는 제외한다(Master 판단).
