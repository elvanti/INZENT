# TASK-SE-06 서버 단일 암·복호화 경로 — 구현 메모

기준: `plan/tasks.md` SE v2 SE-06 행(+ done_when 추가 ①②), D-060 ②③, D-061 ⑦(K7), D-057 서버판 ①⑧, schema §11-1, code/TASK-SE-03·SE-04.
방식: **확장(expand)**. 서버 경로를 더하고 옛 브라우저 경로는 그대로 둔다(SE-17 front 전환·SE-20 제거). front 코드는 바꾸지 않아도 컴파일·테스트가 그대로 돈다.

## 변경 파일

| 파일 | 내용 |
|---|---|
| `back/api/src/modules/sensitive/envelope.ts`(신규) | node:crypto AES-256-GCM 봉투. crypto-core 형식·AAD(`"bz1"|tenant|dek|field_type`)와 바이트 단위로 같다 |
| `.../sensitive/key-store.ts`(신규) | `DbTenantKeyStore`: data_key 테넌트 행 조회·`tenant_key_ensure`(bz_crypto). active `tenant_kek` 버전 없으면 503 `kek_unavailable` |
| `.../sensitive/service.ts`(신규) | `sealField`·`openField`(keyring 대여, 업무 트랜잭션 밖), `assertFullView`(K7), `auditFullView`, `maskValue` |
| `.../sensitive/keyring.ts` | `TenantKeyStore.findById(sessionTenantId, id)`로 바꿈(RLS 아래 조회) |
| `.../sensitive/index.ts` | `PUT /customers/:id/sensitive`에 평문 `rrn`·`medicalNote`(섞으면 400 `mixed_encryption`, 날짜 틀리면 `invalid_rrn`, 앞6·뒤1 파생 저장). 신규 `GET /customers/:id/sensitive-view`, `GET /claims/:id/sensitive-view`(기본 마스킹, `view=full` = K7 + `sensitive_full_view` 감사). `sealClaimValues` export, keyring 타입 re-export, onClose 때 캐시 0 채움 |
| `back/api/src/modules/claims/routes.ts` | `values`의 민감 필드 평문 허용 → 서버 암호화. 민감 필드가 오면 전체 교체·검증, 없으면 그대로. 양식 읽기·암호화를 업무 트랜잭션 앞으로 |
| `back/api/src/config.ts` | `BZ_KEK_PROVIDER` prod-like 필수(production은 기존 가드로 aws-kms만) — done_when ② |
| **영역 밖(연결에 필요)** `back/api/src/{auth/config.ts,server.ts,audit.ts}` | `AuthDeps.kek?`, server가 `createKekProvider` 주입·dev PGlite에 tenant_kek 행, 감사 `sensitive_full_view`·meta 키 `fields` |
| **영역 밖** `back/jobs/src/tasks/bootstrap.ts`, `back/jobs/test/cli.test.ts` | bootstrap이 active `tenant_kek` 버전 행을 없을 때만 넣는다(스테이징·운영에서 필요) |
| **영역 밖** `tooling/docker/image-smoke.sh`, `tooling/compose/compose.test.mjs` | done_when ②: ⑥에 aws-kms 설정, `SECRET_ENV`에 KEK 3종 |
| `tooling/eslint/{app-rules.mjs,rules/index.mjs,rules/crypto-names.mjs(신규),app-rules.test.mjs}` | `bozone/r9-decrypt-field`(decryptField = sensitive + 옛 경로 허용 목록만), `bozone/dek-wrap-frozen`(wrap/unwrap/rewrapDek 새 import 금지, 지금 쓰는 파일만 허용). namespace import·`export *`도 막음. fixture 테스트 |
| 생성물·문서 | `back/api/openapi.json`, `front/web/src/platform/api/generated.ts`(추가만), `docs/api/{README,sensitive,claims}.md`, `tooling/docs-api-check/docs-api.test.mjs`(99→101) |
| **영역 밖(front)** `front/web/src/platform/api/sensitive.ts`, `front/web/test/features/auth-security-org-sign.test.ts` | 새 GET 2개를 keepUnusedDataFor 0 목록에 추가, 엔드포인트 수 94→96 |
| 테스트 | 신규 `back/api/test/sensitive-server.test.ts`(10건), `claims-sensitive.test.ts`(평문 거부 케이스 삭제), `keyring.test.ts`(공개 면 import, lint 예외 삭제), config 4개 테스트 픽스처에 KEK 설정 + 가드 행 |

## 결정·근거

- **AAD**: D-060 ② "기존 봉투 그대로"에 따라 v1 AAD(tenant·dek·field_type)를 유지했다. 디스패치의 "entity"(행 id) 결합은 fmt v2(crypto-core·schema §1-1 변경)가 필요해 하지 않았다 → 미결 Q1.
- **K7 게이트 순서**: 역할(`customer.sensitive.read`, assistant·admin 불가) + 담당 설계사 본인 → `auth_session.state='active'`·`device_key_id`·`dev` → TOTP 5분(`mfa_stale`). 세션 조건은 stub이 아니라 0031 열을 실제로 본다. SE-07이 바인딩을 소지 증명으로 바꾸면 그대로 B1을 따른다.
- **마스킹**: 주민번호 = `앞6-뒤1******`(bz_app 열, 누구나), 진료 메모 = 마스킹 보기에 없음, 청구 값 = 숫자 8자리 이상은 끝 4자리, 그 밖은 `***`.
- **키 저장소 컨텍스트**: 키 관리는 시스템 동작이라 RLS 테넌트만 걸고 user는 nil UUID 자리값(`key-store.ts`). 생성 감사는 0030 트리거(actor system).
- **옛 데이터 호환(Master 판단 요청)**: 서버는 기기 래핑 DEK 봉투를 읽지 않는다. 전체값 요청 시 409 `legacy_ciphertext`("다시 입력"). 스테이징은 SE-21로 초기화하므로 **"옛 데이터는 재입력" 정책을 추천**한다(읽기 호환 코드 없음).
- **lint 한계**: `r9-decrypt-field`는 이름 import·re-export·namespace·`export *`·동적 `import()`를 잡는다. `createFieldCrypto(...).decryptField` 같은 메서드 호출은 보지 않는다(front `features/claims/{openFile,pdf/flow}.ts` 옛 경로, SE-17에서 없어짐).
- **로그 위생**: 기존 errors.ts·logging.ts가 이미 zod 값·`err.cause`·DB detail을 싣지 않아 logging.ts는 바꾸지 않았다. 대신 경로마다 평문이 응답·trace 로그에 없음을 테스트로 확인했다(zod 2종·`invalid_rrn`·DB 거부 `rrn_storage_disabled`·청구 검증 오류).

## 검증

- `pnpm verify` exit 0 (Test Files 191 passed / 5 skipped, Tests 2404 passed / 17 skipped)
- `pnpm --filter @bozone/api build` 성공
- 실 PG(CI db-postgres)·스테이징 API 실점검: **미검증**

## 남은 이슈·미결

1. **done_when ① 미완**: `assert_dek_owner`의 기기 래핑 통과 분기는 제거하지 않았다. 지금 제거하면 옛 브라우저 쓰기 경로(파일·문서·서명 획·서명 링크·기기 재래핑, SE-09·10·17·19 영역)와 back/api 테스트 약 14개가 깨진다. 마이그레이션 번호도 Master 확정이 필요하다. 추천: SE-20(행에 "SE-06이 안 했으면 여기서" 명시) 또는 SE-09·10·17 뒤.
2. **계좌·당사자**: `customer_bank_account`·`claim.account_enc`·`claim_party.rrn_enc/id_card_enc`를 쓰는 API가 지금 없다. 새 API는 기능 추가라 하지 않았다. 범위 결정이 필요하다(별도 TASK 추천).
3. **스테이징 배포 전 필수(SE-21)**: compose api에 `BZ_KEK_PROVIDER=local`, `BZ_KEK_LOCAL_KEY_FILE` + 비밀 `kek_local_key`. 없으면 스테이징 api가 기동하지 않는다(이번 변경으로 prod-like 필수). 그리고 jobs `bootstrap`을 한 번 돌려 tenant_kek 행을 넣어야 한다.
4. 테넌트 불일치 봉투: RLS 때문에 다른 테넌트 키는 보이지 않아 `KEY_NOT_FOUND` → 409 `legacy_ciphertext`로 보인다. 감사는 남기지 않는다(트리거가 DEK 테넌트를 강제해 정상 경로로는 생기지 않음).
5. 청구 마스킹 보기는 소유 설계사만 값이 보이고 assistant·admin은 `values: null`(bz_crypto owner_only_crypto).
6. 청구 수정 때 민감 필드를 보내면 암호문이 새로 만들어져 서명이 무효가 된다. front(SE-17)는 바뀐 때만 보낸다.
7. Q1(Master): AAD에 엔티티 id를 넣으려면 봉투 fmt v2(crypto-core·schema·DB 헤더 검사)가 필요하다. 지금은 field_type과 테넌트까지만 묶는다.

## 리뷰 반영(review/SE-06_review.md 조건부 PASS)

- **M1(C2)**: sensitive 공개 면에서 `openField`·`TenantKeyring`·`KeyringError`·키 타입을 뺐다. 내보내는 것은 `sealField`·`sealClaimValues`·`closeSensitive`·라우트·옛 경로 함수뿐이다. 복호화는 이 모듈의 라우트가 K7 게이트와 감사를 거쳐서만 한다. 내부 파일(`service`·`keyring`·`envelope`·`key-store`)을 직접 import하면 경계 R9가 막는다. lint 픽스처 5건(customers·claims·files·app.ts·test)으로 확인했다. 공개 면 export 목록 테스트도 넣었다. keyring 단위 테스트에만 R9 예외 주석 1줄이 있다.
- **m1**: 동적 `import('@bozone/crypto-core')`도 위반으로 잡는다(픽스처 추가). 메서드 호출 한계는 위 "lint 한계"에 적었다.
- **m2**: K7 세션 조건에 `absolute_expires_at > now()`를 더했다. `device_key_id`가 토큰 `dev`와 같아야 한다.
- **m3**: `maskValue` — 13자리는 `앞6-뒤1******`, 그 밖에 숫자만 8자리 이상이면 끝 4자리, 나머지는 `***`.
- **m5**: tenant_kek id는 101부터 쓰는 별도 대역으로 바꿨다(TOTP 버전 id와 겹치지 않음). dev PGlite·테스트도 101로 맞췄다. `kms_key_arn 'kek'`는 표시용 자리값이다. jobs는 KEK를 쓰지 않으므로 jobs 서비스에 KEK env를 줄 필요가 없다(compose는 devops 몫).
- **m4**(기록만): SE-11 전까지 서버 경로는 `unique_id` 동의 검사 없이 `rrn_enc`를 쓴다. 스테이징에서 `customer_rrn_storage`를 켜지 말라는 내용을 런북에 적어야 한다(devops·infra 영역).

## SE-06b 인계: AAD에 행 id 결합(봉투 fmt v2, 리뷰 H1)

목표: AAD = `"bz2" | tenant(16) | dek(16) | field_type(1) | entity_kind(1) | row_id(16)`, 헤더 fmt_version 2. 같은 테넌트·같은 항목 종류 안에서 행 사이에 암호문을 바꿔치기하지 못하게 한다. D-060 ② "기존 봉투 그대로"와 충돌하므로 architect 보강이 필요하다(schema §1-1).

영향 범위(grep 기준):
- **crypto-core** `packages/crypto-core/src/envelope.ts`: `readEnvelopeHeader`가 fmt 1만 받는다 → 2 허용. `encryptField`·`decryptField`는 v1 그대로 두고(브라우저 옛 경로) v2는 서버 전용으로 둘지 결정한다. `field-crypto.ts`·`index.ts` export. crypto-core 테스트(golden 포함).
- **서버**: `back/api/src/modules/sensitive/envelope.ts`(AAD·헤더), `service.ts`(`sealField`/`openField`에 entity kind·row id 인자 추가), `index.ts`(고객 PUT·sensitive-view 2개·`sealClaimValues`), `modules/claims/routes.ts`(POST는 id를 미리 정해야 한다 — 지금은 DB가 만든다 → `randomUUID()`를 INSERT에 넣도록 변경), `keyring.ts`(`withKeyForEnvelope`가 `readEnvelopeHeader` 사용).
- **헤더만 읽는 곳**(fmt 2 허용 확인): `modules/files/routes.ts`, `modules/signing/routes.ts`, `modules/devices/enrollment.ts`(옛 경로).
- **DB**: `app.enc_dek_id`(0003, offset 5..20 — v2에서도 같은 위치로 유지하면 변경 없음), 봉투를 다루는 트리거 0005·0007·0023(commitment = 암호문 sha256, 영향 없음)·0030(`file_key_enc_dek` CHECK의 field type offset). `app.enc_blob` 도메인은 magic만 검사한다.
- **front**(옛 경로, SE-17에서 제거): `features/{customers,claims}/flows.ts`, `claims/{openFile,pdf/flow}.ts`, `platform/keystore/**`. v1을 계속 읽는 한 영향 없음.
- **테스트**: `back/api/test/sensitive-server.test.ts`(바꿔치기 거부 케이스 추가), crypto-core golden 벡터.
- 데이터: 서버 경로 봉투는 SE-21 초기화 뒤에만 생기므로 실데이터가 쌓이기 전에 하면 재암호화가 필요 없다.

## rebase 충돌 해결(협업자 2026-11-28 고객 계좌·0032~0037 위로)

- 해결한 파일: `sensitive/index.ts`(협업자 계좌 4개 라우트와 SE-06 보기 2개 라우트를 둘 다 살림. hunk가 엇갈려 있어 협업자 블록 → SE-06 블록 순서로 다시 맞춤), `docs/api/{README,sensitive}.md`(표와 변경 이력 둘 다), front `platform/api/sensitive.ts`(캐시 목록 둘 다), 수치 테스트(엔드포인트 100+2=102, operation 105+2=107). `openapi.json`·`generated.ts`는 `node tooling/verify/generated.mjs all`로 다시 만들었다.
- 공개 면: 협업자가 export를 새로 추가하지 않았다. 계좌 라우트는 모듈 안 라우트라 openField·키링이 밖으로 나가지 않는다. C2 원칙은 그대로 유지된다.
- **통합 필요(별도 TASK)**: 협업자 계좌 기능(`addCustomerAccount`·`getCustomerAccountSensitive`)은 옛 브라우저 경로를 쓴다(`accountEnc` 봉투 + `dataKey`, 기기 앞 래핑본 반환, `sensitive_fetch` 감사). 서버 경로로 옮기려면 다음이 필요하다. ① 추가 API가 평문 계좌번호·예금주를 받아 `sealField(…,'bank_account')`로 저장한다 ② 보기는 `…/accounts/:accountId/sensitive-view`로 기본 마스킹(끝 4자리), `view=full`이면 K7 + `sensitive_full_view`를 남긴다 ③ 청구 불러오기(5618325)가 서버 복호화 값을 쓰도록 바꾼다 ④ front 계좌 화면을 평문 전송으로 바꾼다(SE-17 범위). 지금은 두 경로가 따로 동작한다.
- 협업자 0035·0037은 `customer_rrn_storage`·`customer_account_storage` 기본값을 on으로 바꿨다. 리뷰 m4(SE-11 전 동의 검사 없음)는 이제 "플래그를 켜지 말라"로 막을 수 없다. SE-11의 우선순위를 올려야 할지 Master 판단이 필요하다.
