# TASK-SE-03 — KEK 공급자 + 테넌트 DEK·색인 키 서비스 (구현 메모)

근거: `plan/decisions.md` D-060 ②④(M1-2·M2), `plan/schema.md` §11-1, `plan/tasks.md` SE v2 SE-03 행(파일 영역은 초판 SE-03 행).
상태: 서비스·포트·테스트만. **데이터 경로(브라우저 암호화)는 바꾸지 않았다.** 조립 루트(server.ts)에서도 아직 부르지 않는다.

## 변경 파일

| 파일 | 내용 |
|---|---|
| `packages/shared/src/crypto-ports/index.ts` | (공유 export — Master 알림) `TENANT_KEY_PURPOSES`, `TenantKeyPurpose`, `KekContext`, `GeneratedDataKey`, `KekProvider` 추가. 기존 내용 변경 없음. shared `index.ts`는 이미 `export *` 라 손대지 않음 |
| `back/api/src/adapters/kms/{index,local,aws,context,errors}.ts` | 새 파일. `LocalKekProvider`, `AwsKmsKekProvider`(`KmsSender` 주입 가능), `createKekProvider(config)`, `KekError` |
| `back/api/src/modules/sensitive/keyring.ts` | 새 파일. `TenantKeyring`, `TenantKeyStore`(저장소 포트), `KeyringError` |
| `back/api/src/config.ts` | (공유) KEK 설정 6개 + `SECRET_KEYS` 3개 + production 가드 + 교차 제약 |
| `back/api/package.json`, `pnpm-lock.yaml` | `@aws-sdk/client-kms` **3.1164.0** 정확 고정(2026-11-06 게시, 21일 경과 = 2주 규칙 충족, 기존 `client-s3` 3.1164.0과 같은 세대라 lockfile 변경 18줄) |
| `back/api/test/adapters/kms/kek.test.ts` | 새 테스트 |
| `back/api/test/modules/sensitive/keyring.test.ts` | 새 테스트. `eslint-disable-next-line no-restricted-imports`(경계 R9) 1줄 — 아래 "남은 이슈" |
| `back/api/test/env-staging.test.ts` | production 전용 KEK 가드 테스트 1건 추가 |
| `docs/api/environment.md` | **영역 밖**: `tooling/docs-api-check`가 config 키 집합 == 문서 키 집합을 강제해 `pnpm verify` 통과에 필요. 표 6행·가드 1행·staging 예외 4번·교차 제약·`_FILE` 대상 추가 |

## 설계 요약

- **KEK 포트** `KekProvider { kind; generateDataKey(ctx) → {plaintext 32B, wrapped}; unwrap(ctx, wrapped) }`. `ctx = {tenantId, dekId, purpose}`.
  - AWS KMS: `GenerateDataKey(KeyId, KeySpec=AES_256, EncryptionContext={tenant_id, dek_id, purpose})`, `Decrypt(KeyId, CiphertextBlob, EncryptionContext)`. KeyId를 Decrypt에도 줘 다른 키 래핑본을 거부. 응답 길이(32B) 검사.
  - 로컬: AES-256-GCM, 형식 `ver(1)|iv(12)|tag(16)|ct(32)`, AAD = `"bzkek1\n" + 정렬된 k=v`(KMS 문맥과 같은 세 값). 마스터키 정확히 32B.
  - 오류: `KekError(code, reason?)` — reason은 SDK 오류 **이름**만(예 `InvalidCiphertextException`). 원문 메시지·`cause`·키·래핑본은 싣지 않는다.
- **운영 기동 거부(M2)**: `isProdLike` 블록 안에서 `BZ_KEK_PROVIDER=local` 또는 `BZ_KEK_LOCAL_KEY`가 있으면 거부, 예외는 `stagingLocalKek`(staging만, D-060 K1). `'production'` 직접 비교를 늘리지 않으려고(`env-staging.test.ts`가 1개로 고정) 기존 `stagingMailException`과 같은 "staging 예외 함수" 방식을 썼다. 로컬 키를 비상 사본으로 함께 넣는 것도 production에서 거부(D-060 ④ "로컬 비상 사본 두지 않음").
- **TenantKeyring**(modules/sensitive):
  - `activeKey(tenant, purpose)`: `store.findActive` → 있으면 `keyById`, 없으면 `randomUUID()` id로 KEK `generateDataKey` → `store.ensureActive`(schema §11-1 `tenant_key_ensure` 의미: 없을 때만 INSERT, 지면 이긴 행 반환). 경합에서 지면 내 평문을 0으로 채우고 이긴 행을 푼다.
  - `keyById(sessionTenant, keyId, purpose)`: 캐시 → 없으면 `store.findById`. **행(또는 캐시 항목)의 tenant ≠ 세션 tenant면 KEK 호출 전에 `TENANT_MISMATCH`**, 용도 다르면 `PURPOSE_MISMATCH`, 없으면 `KEY_NOT_FOUND`. KEK 문맥은 요청값이 아니라 **행 값**으로 만든다 → 래핑본을 다른 행에 옮기면 KEK가 거부(이중 검사, M1-2).
  - `keyForEnvelope(sessionTenant, envelope)`: crypto-core `readEnvelopeHeader`로 dek_id를 읽어 `keyById(..., 'tenant_dek')`(AAD 기반 선택).
  - 캐시: `Map<dekId, {tenantId, purpose, key: Buffer, expiresAt}>`, TTL 5분(기본), 최대 1000개 [제안], 만료·축출·`evict(tenant?)`·`close()` 때 `fill(0)`. 접근마다 + 60초 `unref` 타이머로 만료 정리. 같은 id 동시 해제 시 새 버퍼를 0으로 채우고 기존 것을 돌려줌(사용 중 버퍼를 지우지 않게).
  - `evict(tenantId)` = DEK 회전·테넌트 파기 때, `evict()` = KEK 회전 때, `close()` = 종료 때 부른다(호출 연결은 후속).
  - 반환 `TenantKey.key`는 캐시 소유 버퍼다. 호출자는 보관하지 말고 다음 await 전에 쓴다.

## 환경 변수 (api)

| 이름 | 필수 | 설명 |
|---|---|---|
| `BZ_KEK_PROVIDER` | 아니오(아직 미연결) | `local` \| `aws-kms`. production에서 `local` 거부 |
| `BZ_KEK_LOCAL_KEY` (`_FILE`) | local일 때 | 정확히 32바이트 base64url. production에서는 주기만 해도 거부 |
| `BZ_KMS_KEY_ID` | aws-kms일 때 | KMS 대칭 키 ARN/alias ARN |
| `BZ_KMS_REGION` | 아니오 | 기본 `ap-northeast-2` |
| `BZ_KMS_ACCESS_KEY_ID` (`_FILE`), `BZ_KMS_SECRET_ACCESS_KEY` (`_FILE`) | 아니오(짝) | 없으면 SDK 기본 체인. Lightsail은 파일 주입 |

## 스테이징에 넣을 비밀 파일 (SE-21 devops)

- `${BZ_SECRETS_DIR}/kek_local_key` — 32바이트 난수 base64url 한 줄(예: `openssl rand 32 | basenc --base64url`), 0400.
- compose api: `BZ_KEK_PROVIDER: local`, `BZ_KEK_LOCAL_KEY_FILE: /run/secrets/kek_local_key`, secrets 항목 `kek_local_key`.
- 운영(SE-22): `kms_access_key_id`, `kms_secret_access_key` 파일 + `BZ_KEK_PROVIDER=aws-kms`, `BZ_KMS_KEY_ID`. 로컬 키 파일은 두지 않는다.

## 검증

- `pnpm verify` exit 0 (lint·format:check·typecheck·test 185 파일 통과/5 skip·tokens·erd·nginx·openapi·codegen).
- `pnpm --filter @bozone/api build` 성공.
- 테스트 항목: 로컬 왕복·문맥 3종 불일치·다른 마스터키·변조·형식, `_FILE` 주입, KMS 명령 입력(KeyId·AES_256·EncryptionContext) 대조, KMS 문맥 불일치 → `KEK_UNWRAP_FAILED`(SDK 메시지 미노출), 응답 길이 이상, 설정 → 공급자 선택·필수 짝, 캐시 TTL 경계(5분-1ms 적중, 5분 만료 → 버퍼 0·재해제), 최대 개수 축출 0 채움, evict·close 0 채움, 경합 패배, TENANT_MISMATCH(캐시 적중·미적중 모두, KEK 미호출), PURPOSE_MISMATCH, KEY_NOT_FOUND(메시지에 id 없음), 래핑본 행 바꿔치기 실패, production local 거부·staging 허용·로컬 키 동봉 거부.

## 남은 이슈·후속 TASK에 넘길 것

1. **저장소 구현 없음**: `TenantKeyStore`의 DB 구현(data_key `scope='tenant'`·`wrapped_kek`, `tenant_key_ensure`, bz_crypto 풀)은 0030(SE-04) 뒤 연결 TASK(SE-06)가 만든다. 마이그레이션은 이 TASK에서 만들지 않았다(테이블 변경이 SE-04 범위).
2. **`kms_key_version`**: 레코드에 KEK 버전을 담지 않았다. schema §11-1 [확인필요](`tenant_kek` 한 용도 vs 두 용도)는 SE-04가 정하고, 그때 `TenantKeyRecord`에 `kmsKeyVersion`을 더하면 된다.
3. **필수화**: `BZ_KEK_PROVIDER`는 지금 선택 값이다. production에서 필수로 하면 `tooling/docker/image-smoke.sh` ⑥(BZ_ENV=production 기동)이 깨져 영역 밖 수정이 필요해 미룸. 연결 TASK에서 prod-like 필수 + image-smoke·`tooling/compose/compose.test.mjs` `SECRET_ENV` 목록 갱신.
4. **lint 예외 1줄**: keyring 단위 테스트가 sensitive 내부를 직접 import(경계 R9). 대안은 `modules/sensitive/index.ts`에서 re-export(영역 밖이라 안 함). SE-06이 index로 내보내면 예외를 지운다.
5. **TENANT_MISMATCH 감사**: keyring은 오류 코드만 던진다. 감사 기록(D-060 ② "거부하고 감사")은 호출하는 sensitive 경로(SE-06) 몫.
6. **기존 TOTP `KeyProvider`**(`auth/key-provider.ts`)는 그대로. KMS 공용화는 범위 밖으로 판단(요청 범위에 없음).
7. **봉투 암·복호화**: crypto-core `DataKey`는 원문 바이트를 받는 생성 함수가 없어 keyring 키(Buffer)로 바로 `encryptField`/`decryptField`를 쓸 수 없다. SE-06에서 crypto-core에 `importDataKey(id, raw)` 같은 진입점이 필요(공유 패키지 — Master 판단).

## 리뷰 반영 (review/SE-03_review.md 조건부 PASS → M1·M2·L1~L6)

- **M1**: 키를 반환하지 않고 `withActiveKey`·`withKeyById`·`withKeyForEnvelope(…, fn)` 콜백으로만 빌려준다. 항목마다 `refs`를 세고, 사용 중에 만료·축출·`evict`가 오면 캐시에서만 빼고(`dead`) 0 채움은 마지막 사용이 끝날 때 한다. 빌려줄 때 키가 전부 0이면 `KEY_ZEROED`를 던지고 콜백을 부르지 않는다. 재현 테스트: 콜백이 await하는 동안 TTL 경과·`evict`·maxEntries 축출이 와도 키가 살아 있고, 끝난 뒤 0으로 채워지는지 확인한다. 옛 `activeKey`·`keyById`·`keyForEnvelope`(버퍼 반환)는 없앴다.
- **M2**: `kmsClientConfig()`에서 `connectionTimeout 2000ms`·`requestTimeout 3000ms`·`maxAttempts 2`(재시도 1회)를 고정한다([제안] 값). smithy `TimeoutError`는 `KEK_TIMEOUT`으로 바꾼다. 실제 `KMSClient`에 가짜 핸들러를 넣어 시도 횟수가 2인지 확인한다.
- **L1**: `LocalKekProvider`의 키를 `#key`로, 키링 상태를 `#cache` 등 ES private 필드로 바꿨다. 직렬화 테스트를 추가했다.
- **L2**: 로컬 unwrap에서 `concat`을 없앴다(update 출력 그대로 반환, final이 실패하면 0 채움).
- **L3**: `ensureActive`가 예외를 던지면 생성한 평문을 0으로 채운다. 테스트를 추가했다.
- **L4**: 실제 `KMSClient`와 가짜 `requestHandler`로 요청 JSON(`x-amz-target`·EncryptionContext·base64 CiphertextBlob)과 응답 base64 역직렬화를 확인하는 테스트를 추가했다.
- **L5**: `packages/shared` crypto-ports에 `TENANT_KEY_DB_PURPOSE = {tenant_dek:'field', tenant_index:'index'}`를 고정하고 주석에 "문맥 값 ≠ DB 값"을 적었다(공유 export 추가 — Master 알림). 테스트를 추가했다.
- **L6**: 캐시 항목의 tenantId를 저장할 때 소문자로 바꾸고, `evict(tenantId)`도 소문자로 비교한다.
- **M3**(연결 TASK 조건, 이번에는 구현하지 않음): 연결 TASK에서 `BZ_KEK_PROVIDER`를 prod-like 필수로 바꾸고 production은 `aws-kms`만 허용한다. image-smoke ⑥과 `tooling/compose/compose.test.mjs`의 `SECRET_ENV`도 함께 갱신한다(위 남은 이슈 3과 같음).
- 검증: `pnpm verify` exit 0(185 파일 통과/5 skip, 2331 테스트), `pnpm --filter @bozone/api build` 성공.
