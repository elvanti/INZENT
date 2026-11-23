# D-053 T1-4 암호 반박 검토 — 기기 추가·분실 구현 전체(TASK-035, FN-060)

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용) / 2026-11-23
- 대상(main 커밋분): 0017(41f3fff)·0018(4ebee55), `back/api/src/modules/{devices,key-loss,sensitive}/**`, `back/jobs/src/tasks/key-shred.ts`, `front/web/src/platform/keystore/**`(enroll 포함), `front/web/src/features/{devices,key-loss,security}/**`, crypto-core 공개 API 사용처
- 기준: D-024(서버는 평문을 보지 않음, 토큰·MFA는 정책 게이트), D-028, D-053(N25 B·N29 A·N31 (a)~(d)·G1~G5, T1-4 행), AGENTS §8
- 이전 검토(D053-T0-2·T1-1·T1-2·T1-3과 각 재검토)에서 다룬 지적은 반복하지 않는다. 남은 위험과 조합 공격만 본다.
- 작업 트리 주의: 검토 시점의 작업 트리에는 다른 워커의 미커밋 T2-1 변경(`sensitive/index.ts`·`claims/routes.ts`·`test/support.ts` 등)이 있었다. 판정은 HEAD(abef375) 기준이며, 인용한 sensitive 줄 번호도 HEAD 기준이다. 미커밋 `GET /claims/:id/sensitive-values`도 같은 dev 게이트 패턴이라 결론은 바뀌지 않는다.

## 판정: **FAIL** (차단 1건: H1)

H1은 비밀번호+TOTP만 가진 행위자가 N31 (a) B(메일 링크+24시간 유예+취소)를 거치지 않고 민감정보 전체를 즉시·영구 파괴할 수 있는 경로다. 실키로 재현했다. 수정은 마이그레이션 없이 가능하다(아래 수정안). 나머지는 Medium 3·Low·Info이며 비차단이다.

## 실행 검증

| 항목 | 결과 |
|---|---|
| `npx vitest run back/api/test/{device-enrollment,devices,devices-first-session,key-loss,sensitive}.test.ts back/api/test/characterize/{devices,sensitive}.test.ts back/db/test/{m9-enroll,m9-shred}.test.ts front/web/test/features/{devices,key-loss} --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2` | **13파일·155건 통과, EXIT 0** |
| 공격 재현 | 스크래치 임시 vitest(PGlite, `startTestApp`, crypto-core 실키) 4건. 끝난 뒤 디렉터리를 삭제했다 |
| 프로세스 | 이 검토가 띄운 서버·브라우저는 없다(vitest 단발 실행만, 종료 확인). 실행 중이던 다른 vitest(5669 등, enroll-flow)는 다른 워커 것이라 건드리지 않았다 |
| 확인하지 못한 것 | 실 PG 동시성(로컬 금지). 헤드리스 E2E는 이번 지적이 모두 API 수준에서 재현돼 생략했다 |

재현 결과(요약):

| # | 시나리오 | 결과 |
|---|---|---|
| S1 | P가 A(손에 있음)와 S(승인으로 정상 추가, 이후 저장소 정리로 키 소실 가정)를 active로 가짐. 공격자는 비밀번호+TOTP로 로그인만(dev 없음) → `POST /devices/{A}/revoke` | **200**. P의 래핑본은 S 앞에만 남고 세대는 `active` 그대로다. 메일 0건 |
| S1b | 공격자 로그인(최근 MFA) → P가 비밀번호 재설정(전 세션 폐기, 남은 세션 0) → 1분 뒤 공격자의 남은 access로 A 폐기 | **200** |
| S2 | XSS 상당: A 세션 토큰과 A 키스토어 키만으로 사람 개입 없이 공격자 키 X 등록 요청→verify→challenge 열기→confirm→재래핑→activate | **200**, 메일 0건. 다른 브라우저에서 X로 로그인해 진료 메모 원문 복호화 성공 |
| S3 | 정상 등록(B)이 rewrapping 상태일 때, 비밀번호+TOTP 공격자가 `/devices/{A}/use`로 dev=A만 얻고(소지 증명 없음) 등록 id를 안다고 가정 → 쓰레기 래핑본 제출 | 공격자 제출 **200**(rewrapDone=total). 정상 A의 재래핑 목록은 **빈 페이지**라 제출 0건·`skipped` 0(이상 신호 없음) → activate **200**. B는 모든 DEK를 열 수 없다 |

## 안건별 판정

### 안건 1. `useDevice` 소지 증명 부재(R4): dev에 기대는 게이트 전수
`/devices/:id/use`(`devices/routes.ts:139-161`)는 본인 active 기기 id만 맞으면 아무 세션에 dev를 붙인다. dev(`a.dev`)를 쓰는 곳 전부:

| 게이트 | 위치(HEAD) | 개인키 없이 dev만으로 얻는 것 | 판정 |
|---|---|---|---|
| 고객 민감 조회·파일 키·서명 획 | `sensitive/index.ts:232·290·335` | 그 기기 앞 래핑본과 암호문뿐. 개인키 없이는 무의미 | 안전 |
| 청구 문서 등록·document-ready | `sensitive/index.ts:424·498` | 서명 완료 청구에 쓰레기 문서를 올려 document_ready로 전이(무결성·가용성) | Low(L1) |
| 등록 verify | `enrollment.ts:161-166`·`305-397` | 코드를 모르면 시도 소모(5회 잠금) DoS뿐 | Low(기존 Info 범위) |
| 등록 confirm | `enrollment.ts:400-482` | 소지 증명 c가 필요해 막힌다(T1-1 H1 수정) | 안전 |
| **등록 rewrap 조회·제출·activate** | `enrollment.ts:485-656`(`assertApprover`는 `approver = dev`만 본다) | confirm 뒤 단계는 c를 다시 요구하지 않아, dev=A인 아무 세션이나 쓰레기 래핑본을 선점하고 활성화할 수 있다(S3) | **Medium(M2)** |
| 기기 폐기 | `enrollment.ts:659-712` | dev가 아예 필요 없다. 그러나 H1을 "dev가 있는 세션만 폐기"로 고치면 `/use`로 우회된다 | H1의 수정 설계 제약 |
| key-loss·devices/first·recipient-keys | - | dev 미사용 | 해당 없음 |

결론: 현재 **기밀성**이 dev 소지에 기대는 곳은 없다. 문제는 ① confirm 이후 단계(S3), ② 폐기처럼 "남는 기기가 실제로 쓸 수 있는가"를 보장해야 하는 게이트를 dev로 고치려 할 때다.
우선순위:
- P0(H1과 같이): 폐기 전용 소지 증명. 아래 H1 수정안.
- P1(W2 병행): 등록 후속 단계에 c 재제출 요구(M2 수정안). 이것으로 R3(재봉인)도 함께 해소된다.
- P2(오픈 전): `useDevice` 소지 증명(근본안). `/use`를 두 단계(봉인 challenge → proof)로 바꾼다. front `bindLocalDevice`(`features/auth/flow.ts:11-25`)·`features/devices/flows.ts:150`에 unwrap 1회가 추가된다. characterize에는 `/use` 단언이 없다(grep). `back/api/test/{devices,sensitive,device-enrollment}.test.ts` 헬퍼를 교체해야 한다. 바인딩 시점 증명이라 이후 키가 사라진 경우까지는 보장하지 못하므로 H1에는 액션별 증명이 여전히 필요하다.

### 안건 2. 조합 공격(행위자별)

| 행위자 | 평문 획득 | 영구 파괴 | 은밀한 기기 추가 |
|---|---|---|---|
| 비밀번호+TOTP 탈취자(메일 없음) | 불가(PoP·지문, R5 사회공학만) | **가능**: 오래된 active 기기가 있으면 손에 든 기기를 즉시 폐기(H1, S1). 비밀번호 재설정 뒤에도 남은 access로 가능(S1b) | 불가(confirm PoP). 정상 등록 중이고 등록 id가 새면 쓰레기 활성화(M2, S3) → 이어서 H1로 원 기기 폐기 시 전량 파괴 |
| 비밀번호+TOTP+메일 | 파기 뒤 재시작으로 미래 데이터(N31 수용 위험) | 선언→24h→파기(수용 위험, 취소 메일 경보) | 재시작 기기(알림 메일 있음) |
| 비밀번호+TOTP + 사용자의 정상 분실 선언 | 파기 직후 `/devices/first` 재시작 경쟁에서 이기면 새 세대를 공격자 기기가 차지(L3) | - | 재시작 알림 메일이 경보 |
| 비밀번호만 | 불가 | 개별 민감 필드를 쓰레기 암호문으로 덮기(일반 쓰기 권한, 암호 문제 아님, Info) | 불가. pending 기기 폐기(MFA 불필요)·등록 재요청으로 정상 등록 방해(DoS) |
| 악의적 assistant·서명 링크 고객 | 불가(DEK 소유자 슬롯 선점은 T0-2 H1로 막힘) | 열 수 없는 DEK를 만들어 그 planner의 **기기 추가를 영구히 막는다**(M3). 마지막 기기를 잃으면 파기로 이어진다 | 불가 |
| 악의적 서버(D-024 범위: 수동 유출) | 불가(코드 해시·challenge HMAC 페퍼, 토큰 해시, 래핑본만) | - | - |
| 능동 악의 서버·DB 쓰기자(범위 밖) | `/recipient-keys`에 자기 공개키를 끼우면 이후 새 DEK를 읽는다. 클라이언트는 수신자 집합을 검증하지 않는다(Info I1) | 래핑본 삭제 | device_key 행 삽입 |
| XSS 1회(CSP `script-src 'self'` 우회 전제) | 실행 중 전량(키스토어 CryptoKey 사용, 본질) | 다른 기기 폐기 + 로컬 키 삭제 | **가능, 알림 없음**(S2, M1). 일회성 실행이 영구 열람 권한으로 바뀐다 |

### 안건 3. 남은 Low/Info의 결합 위험
- **마지막 기기 폐기 DB 미강제 + "active 수 ≠ 쓸 수 있는 수"**: API가 세는 것은 active 행 수다. H1은 이 불변식 자체가 틀렸다는 문제다. DB 강제(다음 마이그레이션)도 같은 결함을 가진다. "남는 기기 중 하나의 소지 증명"으로 바꿔야 한다.
- **무상태 토큰 10분 + 폐기 게이트의 세션 미확인**: `requireAccess`(`plugins/auth.ts:21-29`)는 JWT만 본다. 폐기·key-loss request/cancel·등록 단계는 세션 생존을 다시 보지 않는다. 그래서 비밀번호 재설정이 파괴 행위에 대해서는 즉시 차단 수단이 되지 못한다(S1b, H1에 포함). `/devices/first`만 `auth_session_bind_device`로 막혀 있다.
- **N1(풀 수 없는 DEK) + 외부 행위자**: T0-2 N1은 assistant·버그를 원인으로 봤다. 그런데 서명 링크를 받은 고객도 원인이 된다. `sigreq_submit`(`0015:115-118`)은 고객 브라우저가 준 래핑본을 검증 없이 넣는다. 그러면 그 세대의 active DEK가 되고 활성화 누락이 0이 될 수 없다. T1-3은 `incomplete` 안내만 한다(M3).
- **R3 재봉인 + M2**: M2 수정(후속 단계마다 c 재제출)을 하면 재개 때 c가 필요하다. 그래서 재봉인 GET이 필수가 되고 R3이 자연히 해소된다.
- **T1-3 R1(단말 시계)**: 자기 등록만 끊기는 DoS다. 다른 지적과 결합해 위험이 커지지 않는다. 유지(Low).
- **approval 행 잔류**: 공개값(enrollmentId·기기 id·지문)이다. M2 공격에 필요한 등록 id의 출처가 될 수 있지만, 읽으려면 그 브라우저의 같은 출처 실행 권한이 필요하다. 그 권한이면 M2가 필요 없다. 등록 id는 SPA 주소 `?e=`로 프록시 접근 로그에도 남는다(운영 내부자+비밀번호+TOTP 결합). M2 수정으로 무력화된다.
- **S3의 탐지 공백**: `runRewrap`(`keystore/enroll/rewrap.ts:96-97`)의 `skippedUnexpected`는 "내가 낸 것이 건너뛰어졌다"만 본다. 공격자가 먼저 전부 채우면 목록이 비어 신호가 0이다. "처음 진행인데 rewrapTotal>0이고 내가 낸 수가 0"도 이상 신호로 봐야 한다(M2에 포함).

### 안건 4. 키스토어 XSS 내성
- 비추출 키: `generateDeviceKeyPair`(extractable:false), 로드 시 `extractable !== false` 거부(`keystore/index.ts:116-117`·`150`). 키 바이트 유출은 불가능하다. 다만 같은 출처 스크립트는 IndexedDB의 CryptoKey를 그대로 써서 unwrap할 수 있다. 이것은 웹 암호 모델의 본질이고 D-024의 "웹 코드 공급망 한계"에 해당한다.
- 오라클 노출: `window`·`globalThis` 노출, `postMessage` 수신, HTML 싱크(`dangerouslySetInnerHTML`·`innerHTML`·`eval`)가 모두 없다(grep 0). `openApproverChallenge`는 문맥·필드 255·길이 32로 범용 복호화 오라클이 되지 않는다(T1-3에서 확인한 대로). `rewrapForNewDevice`는 지문이 고정된 새 기기로만 다시 래핑한다. 모듈 함수가 XSS에 추가로 주는 능력은 없다.
- 행 조작: XSS는 추출 가능 키를 만들어 내보낸 뒤 extractable:false로 다시 import해 사용 중·대기 행에 심을 수 있다. 로드 검사로는 "한 번도 추출되지 않았다"를 증명할 수 없다. 대기 행에 심으면 새 기기(B)의 개인키를 공격자가 알게 된다. 이것도 B 출처의 XSS라서 본질적 위험이다(Info I2).
- CSP: `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`(`front/web/security-headers.json`). 같은 출처 파일 본문은 `application/octet-stream`이고 Bearer가 필요해 스크립트나 SW로 실을 수 없다. 방어 심층화로 `require-trusted-types-for 'script'` 추가를 권한다(Info).
- 결론: 키스토어 자체의 XSS 내성은 합격이다. **남는 문제는 XSS가 일회성에서 영구 권한으로 바뀌는 경로(M1, 등록 알림 부재)다.**

## 지적

### High
**H1 (차단). 비밀번호+TOTP만으로 active 기기를 즉시 폐기한다. 남은 active 기기가 실제로는 키를 잃은 기기면 민감정보 전체가 유예·메일 없이 영구 파괴된다.**
- 위치: `back/api/src/modules/devices/enrollment.ts:659-712`(active 폐기 조건은 최근 MFA + active 2대 이상뿐이고, dev·소지 증명·세션 생존 검사가 없다), `back/api/src/plugins/auth.ts:21-29`(세션 생존 미확인), `front/web/src/features/devices/components/DevicesPanel.tsx:93-101`(현재 기기 '이 기기'도 폐기 버튼, 남는 기기의 사용 가능 여부 경고 없음)
- 재현: S1·S1b(위 표). 전제 "서버에는 active인데 키가 사라진 기기"는 흔하다. D-024 PoC 메모, Safari의 사용하지 않는 사이트 저장소 정리, `storage_cleared` 사유가 이를 전제로 한다. 기기 목록에는 마지막 사용 시각이 없어 사용자가 어느 기기가 죽었는지 알기도 어렵다. 공격자는 "가장 오래된 기기만 남기기"로 확률적으로 노릴 수 있다. 정상 사용자도 '이 기기'를 폐기해 같은 결과를 스스로 낼 수 있다.
- 기준 위반: N31 (a) B 근거("비밀번호·TOTP 동시 탈취에 의한 데이터 파괴를 유예로 완화")와 N25 B 되돌림 조건("분실 선언·기기 승인은 TOTP 필수 유지 — 데이터 파괴 방지"). 폐기는 래핑본을 즉시 삭제하므로(0003 트리거) 분실 선언과 같은 파괴 효과가 있다. 그런데 메일 확인·유예·취소가 없다. T1-1 재검토 R4의 "revoke는 dev가 필요 없음 → 새 위험 없음"은 이 전제를 보지 않았다.
- 수정안(마이그레이션 없이 가능, 권장 조합)
  1. **active 기기 폐기 = 남는 다른 active 기기의 소지 증명 필수.** `POST /devices/:id/revoke/challenge`(최근 MFA, `a.dev` 필수, `a.dev ≠ 대상`, dev active)가 `c = HMAC(페퍼, 'bozone/device-revoke-pop/v1' ‖ sid ‖ dev ‖ 대상 ‖ issuedAt)`를 dev 공개키로 봉인해 돌려준다(`sealChallenge`를 재사용하고 문맥 tenantId 자리에 대상 id 또는 새 nonce를 쓴다). 폐기 본문은 `{reason, proof, issuedAt}`를 받고, issuedAt 5분 이내인지 확인한 뒤 다시 계산해 `safeEqual`로 비교한다. 상태를 저장하지 않는다. `/use`로 dev를 붙여도 개인키가 없으면 열 수 없다. 대상이 곧 dev인 자기 폐기는 거부하고 "다른 기기에서 폐기"로 안내한다. 쓸 수 있는 기기가 하나도 없으면 분실 선언(유예) 경로뿐이다. 이것이 의도한 결과다.
  2. **세션 생존 확인**: 폐기 트랜잭션 첫머리에서 세션이 살아 있는지 확인한다. 수정안 1로 dev가 필수가 되므로 마이그레이션 없이 `select app.auth_session_bind_device(${sid}, ${dev})`를 재사용할 수 있다. 같은 dev를 다시 기록하므로 동작 변화는 없고, 세션이 폐기·만료됐으면 `session not found` 예외가 나 401로 매핑한다(`devices/routes.ts:112` 선례). dev가 없는 다른 파괴·민감 경로(key-loss request·cancel 등)까지 넓히려면 0022에 `auth_session_assert_live(sid)` DEFINER를 두는 것이 깔끔하다(후속, 비차단).
  3. active 기기 폐기 후 메일 알림(커밋 뒤, 개인정보 없음). `/devices/first` 재시작 알림과 같은 방식이다.
  4. front: 폐기 확인 단계에서 challenge 열기, '이 기기' 폐기 버튼 숨김 또는 안내, "남는 기기를 실제로 쓸 수 있는지 확인" 문구.
  5. 회귀 테스트: S1(기기 없는 세션 → 403 `device_proof_required`), `/use`로 dev만 얻은 세션 → 거부, 대상 자신의 증명 → 거부, S1b(폐기된 세션 토큰 → 401), 정상(다른 기기 증명) → 200. 기존 `device-enrollment.test.ts` 폐기 테스트는 헬퍼를 교체한다(characterize 영향 없음).
  6. (다음 마이그레이션, 비차단) `device_revoke`에 "세대 행 잠금 + 남는 active ≥ 1" DB 강제.

### Medium
**M1. 등록·활성화·폐기에 대외 알림이 없다. 한 번의 승인 침해(XSS 1회, 화면 잠금 안 된 기기 잠깐 접근)가 조용한 영구 열람 권한이 된다.**
- 위치: `enrollment.ts:624-656`(activate는 감사만 남긴다). 재시작(`devices/routes.ts:123-133`)에만 메일이 있다.
- 재현: S2. 사람 개입 없이 API만으로 공격자 기기가 active가 되고, 이후 모든 새 DEK가 그 기기로도 래핑된다. 메일은 0건이다. 사용자가 이를 알 수 있는 곳은 기기 목록뿐이다.
- 수정안: ① activate 커밋 뒤 메일 "새 기기가 추가되었습니다(플랫폼·시각). 본인이 아니면 그 기기를 폐기하고 비밀번호를 바꾸세요". ② (선택) confirm 본문에 TOTP 코드 자체를 요구해 `mfa_at` 5분 창을 재사용하지 못하게 한다. XSS가 사용자의 정상 step-up 직후를 노리는 것을 막는다(가짜 입력 화면 피싱은 남는다). ③ 기기 목록에 등록 시각과 "최근 추가" 강조.

**M2. confirm 뒤 단계(재래핑 조회·제출·활성화)는 `approver = dev`만 본다. `/use`로 dev=A를 얻은 비밀번호+TOTP 세션이 진행 중 등록을 쓰레기 래핑본으로 선점해 활성화할 수 있다(R4의 실제 결과).**
- 위치: `enrollment.ts:205-208`(`assertApprover`), `515·572·637`(approverGate만 확인), `front/web/src/platform/keystore/enroll/rewrap.ts:96-97`(빈 목록이면 이상 신호 없음)
- 재현: S3. 전제는 등록 id를 아는 것이다(API로는 열거할 수 없다. 출처는 SPA 주소 `?e=`의 프록시 접근 로그, A 브라우저의 approval 행·기록 등). H1과 결합하면 "B 쓰레기 활성화 → A 폐기"로 전량 파괴가 된다. H1을 고치면 A 폐기는 B의 증명이 필요하므로 이 결합은 끊긴다. M2 단독으로는 B가 열지 못하는 것(가용성)이다.
- 수정안: c는 결정적이다(`approverChallenge`). rewrap GET·POST와 activate에 `approverProof`(헤더 또는 본문)를 요구해 confirm과 같이 검증한다. 클라이언트는 c를 메모리에만 둔다. 재개용으로 `GET /devices/enrollments/:id/challenge`(approverGate·assertApprover, 같은 c를 다시 봉인)를 추가한다. 이것으로 R3도 해소된다. front `runRewrap`은 처음 진행인데 `rewrapTotal > 0`이고 자기 제출 0이면 활성화하지 않고 중단한다.

**M3. 열 수 없는 DEK(N1)를 외부 행위자도 만들 수 있다. 서명 링크 고객이나 배정 assistant가 그 planner의 기기 추가를 영구히 막는다.**
- 위치: `0015_m9_signing_link_public.sql:115-118`(고객 브라우저가 준 래핑본을 검증 없이 넣는다), `0017`의 활성화 누락 검사, `keystore/enroll/rewrap.ts:96`(`incomplete`는 안내만)
- 영향: 그 세대에서는 다중 기기 중복성이 사라진다. 남은 기기를 잃으면 분실 선언·파기만 남는다. 기밀성 영향은 없다(쓰레기 DEK의 내용은 쓰레기다).
- 수정안: N1 처리 정책을 확정한다. 권장안은 0022의 소유자 전용 DEFINER `device_enroll_skip_unrecoverable(enrollment, dek)`이다. 승인 기기가 연 c 확인을 거쳐 표식 래핑본(구분 가능한 alg 값 또는 별도 표)을 넣고 `sensitive_reentry`를 남긴다. 다른 active 기기(C)가 그 DEK를 열 수 있으면 C에서 재래핑하라고 안내한다. 마이그레이션 전 임시로 클라이언트가 같은 alg의 표식 바이트를 올려 활성화를 허용하는 방법도 있다. 다만 구분할 수 없어 권하지 않는다.

### Low
- **L1. dev만으로 청구 문서 등록·document_ready 전이.** `sensitive/index.ts:424·498`(HEAD). 비밀번호+TOTP와 `/use`면 서명된 청구에 쓰레기 문서를 올려 document_ready로 만들 수 있다. 무결성·가용성 문제이고 평문 영향은 없다. T2-4가 이 경로를 쓰므로 P2 `useDevice` 소지 증명으로 함께 닫는다. 임시 완화로는 T2-4에서 문서 등록 시 `pdfSha256` 대조(T2-5에서 열람 시 검증)를 권한다.
- **L2. pending 기기 폐기에 MFA가 필요 없다.** `enrollment.ts:686`. 비밀번호만 가진 공격자가 진행 중인 정상 등록을 반복해서 끊을 수 있다(DoS). 등록 재요청 취소(T0-2 Info)와 같은 성격이다. 감사·빈도 제한만 확인한다.
- **L3. 파기 직후 재시작 경쟁.** `devices/routes.ts:57-136`. 사용자가 정상적으로 분실 선언을 해 파기되면, 비밀번호+TOTP 공격자(메일 없음)가 먼저 `/devices/first`를 호출해 새 세대를 차지할 수 있다. 재시작 알림 메일이 경보가 되고, 사용자는 비밀번호 재설정(전 세션 폐기) 뒤 다시 선언해야 한다(24시간). 완화안: 재시작에 분실 선언 메일 링크 토큰과 연결된 1회용 "재시작 토큰"을 요구한다(취소 링크와 같은 메일). 0018 보강이므로 후속이다.
- **L4. TOTP를 교체할 수 없다**(`/totp/setup` 409, 범위 밖 관찰). TOTP가 유출되면 비밀번호를 바꾸는 것만이 차단 수단이다. 위 모든 비밀번호+TOTP 시나리오가 끝나는 시점이 "다음 비밀번호 유출 전까지"로만 제한된다. 계정 수명주기 TASK에 TOTP 재등록(최근 TOTP + 메일 확인)을 등록하길 권한다.
- 기존 Low 유지: T1-3 R1(단말 시계, 여유 2분 권장), T1-1 재검토 R3(M2 수정으로 해소), approval 행 잔류(공개값).

### Info
- **I1.** 쓰기 수신자 집합(`/recipient-keys`)을 클라이언트가 검증하지 않는다. 능동 악의 서버나 DB 쓰기자는 자기 키를 끼워 이후 데이터를 읽을 수 있다. D-024 위협 모델(수동 유출)에서는 범위 밖이고 코드 배포 주체의 한계와 같다. 장기적으로는 기존 기기가 새 기기 공개키에 서명하는 인증 사슬(ECDSA 키 추가)을 검토한다. 대외 문구 "운영자도 열 수 없다"의 단서에 포함한다.
- **I2.** 키스토어의 `extractable:false` 로드 검사는 "이전에 추출된 적 없음"을 증명하지 않는다(재import 가능). 같은 출처 XSS 전제이므로 본질 한계다.
- **I3.** CSP에 Trusted Types(`require-trusted-types-for 'script'`)를 추가할 것을 권한다. 현재 HTML 싱크가 0이라 비용이 낮다.
- **I4.** 비밀번호만으로 민감 필드를 쓰레기 암호문으로 덮는 것은 N25 B("TOTP 미등록자도 저장")에 따른 일반 쓰기 권한이다. 암호 설계 문제는 아니다. 민감 필드 변경 이력(이전 암호문 보존)이 없다는 점만 기록한다.
- **확인 통과**: 등록 코드·challenge HMAC 페퍼, 토큰 해시, `own_device_wrap` RLS(dev+소유자+active), confirm PoP 문맥 분리, 키스토어 행 격리·`promotePending` 원자성, key-loss 메일 토큰 fragment, 파기 시 전 세션 폐기, 재시작 TOTP·알림. 이전 검토 결론과 같다.

## W2 민감 TASK 머지 가부
- **T2-1(values_enc)·T2-4(PDF): 머지 불가(H1 수정·재검토 PASS 전까지).** T1-4 행 "차단 0이어야 W2의 민감 TASK 머지"에 따른다. 두 TASK의 개발·리뷰는 병행할 수 있다(H1은 devices 모듈 국소 수정이라 파일이 겹치지 않는다).
- H1 재검토 범위: 위 수정안 1·2·5(필수), 3·4(권장). 재검토는 H1만 보며, S1·S1b·`/use` 우회 회귀 테스트를 확인한다.
- M1~M3: 오픈 전 필수(권장 순서 M2 → M1 → M3). W2 머지 조건은 아니다. L1은 T2-4 착수 시 P2(`useDevice` PoP) 일정과 함께 정한다.

## 재검토 — 2026-11-23

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용). 근거: worktree `.claude/worktrees/agent-ab636ed9dbef8605a`, 브랜치 `worktree-agent-ab636ed9dbef8605a`, 커밋 166a099(기준 5bb50ab), `code/D053-T1-4-fix.md`
- 범위: H1, L2, M1, M2(헤더 재제출·재봉인 GET·결정 3), S3 front 이상 신호, T1-3 R1, devices-panel 테스트 재작성(G3 해당 여부)

### 판정: **PASS** (차단 없음, 새 지적은 Low 1·Info)

### 실행 검증(모두 worktree에서)
| 항목 | 결과 |
|---|---|
| `npx vitest run back/api back/db front/web --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2` | **96파일 통과·4 skip, 902 통과·13 skip, EXIT 0**(타임아웃 없음) |
| `npx vitest run tooling/docs-api-check` | 8/8 |
| `pnpm -r typecheck` | 0 |
| `npx eslint back/api front/web tooling/docs-api-check` | 0 |
| characterize·마이그레이션·crypto-core 변경 | 0(`git diff 5bb50ab 166a099 --stat`) |
| 독립 재현 | 스크래치 임시 vitest(PGlite, 실키)로 한 번에 돌렸다. 끝난 뒤 삭제했고 남은 프로세스는 없다 |

독립 재현 결과:

| 시나리오 | 결과 |
|---|---|
| S1: 기기 없는 세션(비밀번호+TOTP)이 A 폐기, 증명 없음 / challenge 요청 / 가짜 증명 | 403 `device_proof_required` / 403 `device_required` / 403 `device_proof_required` |
| `/use` 우회: dev=S(키 소실)로 A 폐기 challenge → A 키로 열기 / 가짜 증명 / S 자기 폐기 | `UNWRAP_FAILED` / 403 `device_proof_invalid` / 409 `self_revoke`. A·S 모두 active로 유지 |
| 리플레이: 정상 증명을 다른 세션(같은 dev)에서 / 다른 대상(B)에 / `issuedAt+1`로 / 5분 경과 후 | 모두 403 `device_proof_invalid` |
| S1b: 정상 증명을 받은 뒤 비밀번호 재설정(전 세션 폐기) → 같은 토큰·증명으로 폐기 | **401 `unauthorized`** |
| S3: 정상 등록이 rewrapping일 때 `/use`로 dev=A만 얻은 세션의 조회·제출(헤더 없음·가짜)·활성화(가짜) | 모두 403 `approver_proof_required`. 등록은 rewrapping 유지 |
| S3: 같은 공격자의 재봉인 GET | 200이지만 A 공개키로 봉인돼 있어 쓸 수 없다(c는 같고 봉투는 매번 새 임시 DEK) |
| S3 이후 정상 A | 제출 200(`skipped` 0), 활성화 200, 활성화 메일 1건(개인정보 없음) |
| 문맥 분리: 폐기 봉투를 255로 / 다른 scope(tenant id)로 / 승인 봉투를 254로 / 승인 봉투를 medical_note(4)로 | `CONTEXT_MISMATCH` / `UNWRAP_FAILED` / `CONTEXT_MISMATCH` / `CONTEXT_MISMATCH` |

### 항목별 확인
- **H1 해결.** 불변식이 "남는 기기 중 하나가 지금 실제로 개인키를 가지고 있다"로 바뀌었다.
  - 검사 경로: active 대상 → last_device 검사 → `a.dev` 존재와 dev≠대상 → 잠금 뒤 다시 조회한 목록에서 dev가 active인지 → issuedAt이 미래가 아니고 5분 이내인지 → c 재계산과 `safeEqual` → `auth_session_bind_device(sid, dev)`로 세션 생존 확인(죽은 세션이면 401) → `device_revoke`.
  - c = HMAC(페퍼, 라벨 ‖ user ‖ sid ‖ 대상 ‖ dev ‖ issuedAt)이라 세션·대상·기기·시각에 묶인다. 같은 세션·대상으로 5분 안에 다시 써도 이미 폐기됐으므로 404라 이득이 없다.
  - 교차 폐기 경합(A가 S를, S가 A를 동시에 폐기): 사용자 advisory 잠금 뒤 목록을 다시 조회하므로, 뒤에 들어온 요청은 자기 dev가 이미 폐기돼 `device_proof_invalid`가 된다. 0대가 되지 않는다(코드로 추론, 실 PG 미실측).
  - 알림 메일은 커밋 뒤 보내고 고정 문구다(기기 이름·id·IP 없음).
- **L2 해결.** pending 폐기도 최근 MFA가 필요하다. 증명은 요구하지 않는다(파괴가 아니라 등록 취소라 타당). 새 기기 화면의 만료 자동 정리는 MFA가 오래됐으면 서버 폐기가 조용히 실패하고 다음 요청이 취소한다(결정 6). 수용한다.
- **M1 해결.** 활성화 커밋 뒤 메일을 보낸다(재현으로 확인). confirm에 TOTP 코드 자체를 요구하는 선택안은 하지 않았다. 비차단으로 유지한다.
- **M2 해결. 결정 3(증명이 틀려도 등록 유지)은 타당하다.**
  - 종료형으로 하면 등록 id를 아는 비밀번호+TOTP 행위자에게 정상 등록을 끊는 수단을 주게 된다.
  - 유지형이 대가로 허용하는 것은 256비트 c 추측뿐이라 실익이 없다.
  - confirm 단계는 기존대로 종료형이다. confirm 전에는 정상 승인자도 c를 아직 보내지 않았으므로, 틀린 증명은 위조 신호로 보는 것이 맞다.
  - 재봉인 GET은 approverGate·assertApprover 뒤에서만 열리고 승인 기기 공개키로만 봉인한다. code_verified 재개는 사람 지문 대조(체크 단계)를 거쳐 confirm으로 가고, DB의 code_verified 10분 기한도 그대로다.
- **헤더 방식 노출 위험: 낮음.**
  - 운영 로거의 `req` 직렬화기는 id·method·path만 남기고 헤더는 남기지 않는다(`logging.ts:36-40`).
  - 프록시 기본 접근 로그는 사용자 정의 헤더를 남기지 않는다. 쿼리를 쓰지 않은 선택이 맞다.
  - c는 그 등록이 끝날 때까지 bearer 성격이다. 유출되면 dev=A 세션과 최근 MFA를 가진 사람이 재래핑을 이어 갈 수 있다. front는 c를 React 상태에만 둔다. RTK 조회 인자(`originalArgs`·캐시 키)에는 요청 중 잠깐 남는다(아래 Info).
  - 배포 프록시 설정에서 `x-approver-proof`를 로그 대상 헤더로 지정하지 않도록 docs/infra에 한 줄 적기를 권한다.
- **새 오라클: 없음.**
  - 폐기 challenge를 여는 scope는 클라이언트가 고른 대상 id이고(`openRevokeChallenge(userId, targetId, …)`), 필드는 254다. 서버가 실제 DEK 래핑본을 끼워도 254 봉투는 DEK 보유자만 만들 수 있어 decrypt가 실패한다.
  - 기존 필드 id(1~7)·승인(255)과 문맥이 겹치지 않는다(재현).
  - 돌려주는 값은 32바이트 c뿐이다.
- **S3 front 해결(방어 심층화).** 처음 진행이고 `expectedTotal > 0`인데 내가 낸 것이 0이면 `suspicious`로 중단하고 활성화하지 않는다. 서버 M2로 공격 자체가 막히므로 보조선이다(아래 R1).
- **T1-3 R1 해결.** 만료 판정에 2분 여유를 둔다.
- **devices-panel 테스트 재작성: G3 위반이 아니다.**
  - characterize(`back/api/test/characterize/**`)가 아니라 front 기능 테스트다.
  - 정책 변경('이 기기' 폐기 금지, 증명 필수) 때문에 세션 기기를 B로 바꿨을 뿐, 기존 단언을 모두 유지했다: 이유 선택, `last_device` 문구와 분실 선언 링크, mutations 0.
  - 본문 단언은 `{reason}`에서 `{reason, proof, issuedAt}`로 오히려 엄격해졌고, store에 proof·봉투가 남지 않음을 확인하는 단언이 추가됐다.
  - `auth-security-org-sign`의 87 → 89는 주석에 적힌 갱신 규칙대로다. `device-enrollment.test.ts`는 헬퍼만 교체했고 단언은 그대로다(pending 폐기 주석만 L2에 맞게 바뀜).

### 새 지적(비차단)
- **R1 (Low). front S3 신호는 "전부 선점"만 잡는다.** 일부만 선점되면 내가 낸 수가 0보다 크고 `skipped`도 0이라 신호가 없다. 서버 M2가 막으므로 실제 위험은 없다. 강화하려면 `submitted + unrecoverable < expectedTotal`일 때(처음 진행) `suspicious`로 본다.
- **Info.**
  - 폐기·재래핑 증명 실패는 롤백되어 감사가 남지 않는다(coder가 남은 이슈로 기록). 위조 시도 신호이므로 별도 트랜잭션 감사를 후속으로 권한다.
  - pending 폐기와 revoke/challenge 발급은 세션 생존을 확인하지 않는다. 파괴가 아니므로 수용한다. `auth_session_assert_live`(0022 후보)를 만들 때 함께 정리한다.
  - `listEnrollmentRewrap` 요청 동안 `originalArgs`·캐시 키에 c가 잠깐 남는다. `keepUnusedDataFor:0`·`subscribe:false`에 테스트 `expectStoreClean`이 있다. 기존 래핑본 Info와 같은 수준이다.
  - 남은 M3·L1·L3·L4·I1~I4와 `device_revoke` DB 강제는 code 문서의 남은 이슈로 넘어갔다. 확인함.

### W2 민감 TASK 머지 가부
- **H1 차단 해소. T2-1(values_enc)·T2-4(PDF) 머지 가능.** 166a099를 main에 먼저 반영하고, T2-1이 같은 `sensitive`·`devices` 범위를 건드리면 rebase 뒤 전체 테스트를 다시 돌린다.
- 오픈 전 필수: M3(N1 skip-unrecoverable, 0022). 후속: L1(P2 `useDevice` PoP), L3, L4, R1 강화, 증명 실패 감사.
