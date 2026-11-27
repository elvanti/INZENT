# SE-03 리뷰 — KEK 공급자·테넌트 키링 (reviewer, 독립 판정, 2026-11-27)

대상: 커밋 전 SE-03 변경(`back/api/src/adapters/kms/**`, `modules/sensitive/keyring.ts`, `config.ts`, `packages/shared/src/crypto-ports/index.ts`, `back/api/package.json`, lockfile, 새 테스트, `env-staging.test.ts`, `docs/api/environment.md`).
기준: `plan/tasks.md` SE v2 SE-03 행, `plan/decisions.md` D-060 ②④(M1-2·M2), `plan/schema.md` §11-1.

## 판정: 조건부 PASS

SE-03 범위(포트·어댑터·키링·기동 거부)는 기준을 충족한다. 데이터 경로에 아직 연결되지 않았으므로 아래 M1·M2는 **연결 TASK(SE-06) 착수 전 필수 조건**이다. 이 커밋에서 바로 고치면 더 좋지만 SE-03 커밋을 막지는 않는다. L 항목은 권고 사항이다.

## 실행한 검증
- 새 테스트 단독 실행: `pnpm vitest run back/api/test/adapters/kms back/api/test/modules/sensitive/keyring.test.ts back/api/test/env-staging.test.ts` → 3개 파일, 38개 테스트 통과.
- `pnpm verify`, `pnpm --filter @bozone/api build`: 결과는 맨 아래 "실행 결과"에 적는다.

## 항목별 점검

### 1. 암호 사용
- 로컬 KEK는 AES-256-GCM, 12바이트 난수 IV, 16바이트 태그, 버전 바이트를 쓴다. 마스터키는 정확히 32B인지 검사한다. KEK당 래핑 횟수는 테넌트×용도×회전 수 정도라 GCM 난수 IV의 2^32 한도와 거리가 멀다. 문제 없다.
- AAD/EncryptionContext는 `{tenant_id, dek_id, purpose}`이고, 소문자로 정규화한 뒤 키 이름 순서로 정렬해 직렬화한다. 값에 `\n`·`=`가 섞일 수 없다(uuid, 고정 enum). 문맥은 **요청값이 아니라 DB 행 값**으로 만들고, 그 전에 세션 테넌트·용도와 대조해 KEK를 부르기 전에 거부한다. 래핑본을 다른 행으로 바꿔 끼우는 공격과 테넌트 혼동 공격 모두 이중으로 막는다(M1-2 충족). 테스트로도 확인된다.
- DEK 선택: `keyForEnvelope`가 봉투 헤더의 `dek_id`로 행을 찾고, 행 테넌트와 세션 테넌트가 다르면 `TENANT_MISMATCH`를 던진다. 복호화 AAD의 tenant_id는 SE-06에서 crypto-core가 검증한다. 충족.
- 색인 키 분리: purpose `tenant_index`는 별도 행·별도 생성·별도 문맥이다. 캐시 적중 때도 `PURPOSE_MISMATCH`를 검사하고, `keyForEnvelope`는 `tenant_dek`로 고정한다. 분리됨.
- 0 채움: KMS 응답 `Plaintext`(smithy fromBase64가 만든 view)와 `randomBytes` 결과를 `Buffer.from(ab, off, len)` **view**로 캐시에 넣는다. 복사본이 아니라서 `fill(0)`이 실제 바이트를 지운다. 만료·축출·evict·close·경합 패배 때 0으로 채운다. 확인됨.

### 2. 기동 거부(M2)
- `isProdLike` 블록에서 local을 쓰거나 `BZ_KEK_LOCAL_KEY`가 있으면 거부한다(staging만 예외). production+local, production+kms+로컬 키 동봉 모두 거부되는 것을 테스트로 확인했다. staging 예외 함수 방식은 기존 규약(`stagingMailException`)과 맞다.
- `BZ_KEK_PROVIDER`가 빠진 production: 지금은 `createKekProvider`가 null을 돌려주고, 키링을 쓰는 곳이 없어 영향이 없다. image-smoke가 깨지는 문제 때문에 필수화를 미룬 근거도 타당하다. **판정: 지금은 선택 값으로 두는 것을 수용한다. 연결 TASK에서 prod-like 필수로 바꾸는 것(production은 `aws-kms`만)을 조건 M3으로 건다.** 연결 뒤에도 선택 값이면 "공급자 없음 → 평문 경로로 폴백" 같은 실수가 생길 수 있다.

### 3. 비밀 노출
- `KekError`·`KeyringError` 메시지에는 코드와 SDK 오류 **이름**만 담긴다. `cause`를 싣지 않고, SDK 원문 메시지도 버리는 것을 테스트로 확인했다. 설정 오류 메시지에 키 값이 나오지 않는다. 비밀 값 3개가 `SECRET_KEYS`(`_FILE` 주입)에 추가됐다.
- L1 아래 참고.

### 4. KMS 어댑터
- 자격 증명: 정적 키 쌍이 있으면 그것을 쓰고, 없으면 SDK 기본 체인을 쓴다. 한쪽만 주면 config가 거부한다. 리전 기본값은 ap-northeast-2. 명령 입력(KeyId·AES_256·EncryptionContext)은 SDK 계약과 맞는다. Decrypt에 KeyId를 주면 다른 키로 만든 래핑본이 `IncorrectKeyException`으로 거부되므로 적절하다.
- M2 아래 참고(타임아웃).
- 테스트 목: `send` 수준의 가짜라 직렬화(base64 Plaintext 역직렬화)는 검증하지 않는다. client-s3와 같은 방식이라 수용한다(L4).

### 5. 경계
- `keyring.test.ts`의 `eslint-disable-next-line no-restricted-imports`(R9) 한 줄: 테스트 파일에만 있고, 이유와 제거 시점(SE-06에서 index로 re-export)이 적혀 있다. sensitive `index.ts`는 이 TASK 영역 밖이다. **정당하다.** SE-06에서 반드시 지운다.
- crypto-ports는 새 export만 **추가**했다(`TENANT_KEY_PURPOSES`, `TenantKeyPurpose`, `KekContext`, `GeneratedDataKey`, `KekProvider`). 기존 심볼은 바뀌지 않았고 shared는 `export *`라 협업자 코드가 깨지지 않는다. 이름 충돌은 verify(typecheck)로 확인한다.
- 다만 `TENANT_KEY_PURPOSES` 주석은 "data_key.purpose 'field'·'index'에 대응"이라고 되어 있는데, KEK 문맥 값은 `tenant_dek`·`tenant_index`다. 두 이름 공간을 잇는 매핑을 저장소 구현이 정해야 한다(L5).

### 6. 의존성
- `@aws-sdk/client-kms` 3.1164.0으로 정확히 고정돼 있고, client-s3와 같은 버전이다. 메모에 따르면 2026-11-06 게시로 2주 규칙을 충족한다(게시일은 메모 기준이며 이번에 직접 조회하지 않았다). lockfile은 18줄 추가.
- tsup은 `noExternal`로 번들에 넣는다. client-s3도 같은 방식이고 smithy 공통 모듈을 공유하므로 늘어나는 양은 KMS 명령·직렬화 코드 정도다. 번들 크기는 build 결과 참고.

## 지적

| 등급 | 위치 | 문제 | 개선안 |
|---|---|---|---|
| **M1** (SE-06 전 필수) | `modules/sensitive/keyring.ts:36-40, 103, 145` | `TenantKey.key`는 캐시가 소유한 버퍼다. 호출자가 await를 넘겨 쓰는 동안 TTL 정리 타이머·maxEntries 축출·`evict`가 그 버퍼를 0으로 채우면, **전부 0인 키로 `encryptField`가 조용히 성공한다.** 그러면 실데이터가 공개된 키(0x00…)로 저장된다. "다음 await 전에 쓴다"는 주석에만 기대는 구조다. crypto-core가 `DataKey`를 만들 때 WebCrypto importKey가 async라서 await를 거치지 않을 수 없다. | 키링이 `CryptoKey`/`KeyObject`를 캐시하도록 바꾼다(0 채움은 원본 raw만 하고 핸들을 버린다). 또는 `withKey(fn)` 동기 콜백 API를 두거나, 반환 때 복사하고 호출자가 finally에서 fill(0) 하게 한다. 그리고 "쓰기 직전 키가 전부 0이면 거부" 단언을 넣는다. SE-06 crypto-core `importDataKey` 설계와 함께 정한다. |
| **M2** (운영 연결 전 필수) | `adapters/kms/aws.ts:31` | `KMSClient`에 요청·연결 타임아웃이 없다. SDK 기본 NodeHttpHandler는 requestTimeout이 무제한이라, KMS가 멈추면 민감 요청이 무한히 매달린다. 재시도(기본 standard 3회)도 명시돼 있지 않다. | `requestHandler: { connectionTimeout: 2000, requestTimeout: 5000 }`(값은 [제안]), `maxAttempts: 3`을 명시하고 테스트에서 옵션을 확인한다. |
| M3 (연결 TASK 조건) | `config.ts` `BZ_KEK_PROVIDER` | 운영에서 선택 값 | prod-like에서 필수로 바꾸고, production은 `aws-kms`만 허용한다. image-smoke와 compose 비밀 목록도 함께 갱신한다(메모 §3과 같음). |
| L1 | `adapters/kms/local.ts:15` | `private readonly key`는 TS의 private일 뿐이라 열거 가능한 속성이다. 공급자 객체가 로거나 `JSON.stringify`, 오류 컨텍스트에 실리면 KEK가 그대로 직렬화된다. | `#key`(ES private)로 바꾼다. 같은 이유로 키링 `cache`도 `#cache`로 한다. |
| L2 | `adapters/kms/local.ts:38` | `Buffer.concat([d.update(..), d.final()])`이 평문 DEK를 새 버퍼로 **복사**한다. 원본 `update` 출력은 0으로 채워지지 않은 채 GC에 남는다. 생성 쪽 평문도 같다. | `const out = d.update(ct); d.final(); return out;`(GCM의 final은 빈 버퍼를 돌려준다) |
| L3 | `keyring.ts:83-84` | `generateDataKey` 뒤 `store.ensureActive`가 예외를 던지면 `g.plaintext`가 0으로 채워지지 않는다. | try/finally로 실패 경로에서 fill(0) 한다. |
| L4 | `test/adapters/kms/kek.test.ts` | `send` 가짜라 SDK 직렬화 계약을 검증하지 못한다. | 실제 `KMSClient`에 가짜 `requestHandler`를 넣어 요청 JSON(EncryptionContext, base64)과 응답 역직렬화를 확인하는 테스트 1건을 권고한다. |
| L5 | `crypto-ports/index.ts`·schema §11-1 | 문맥 용도(`tenant_dek`/`tenant_index`)와 DB 용도(`field`/`index`) 이름이 다르다. 매핑이 틀어지면 기존 래핑본을 풀지 못한다. | 저장소 구현에 고정 매핑 상수와 테스트를 둔다. 주석에 "문맥 값 ≠ DB 값"을 명시한다. |
| L6 | `keyring.ts:121` | `evict(tenantId)`는 대소문자를 구분해 비교하는데, `check`는 소문자로 비교한다. 대문자 uuid가 들어오면 축출이 빠질 수 있다. | 저장할 때 `tenantId`를 소문자로 정규화한다. |

## 실행 결과
- `pnpm verify` → exit 0(lint·format:check·typecheck·전체 test·tokens 등).
- `pnpm --filter @bozone/api build` → 성공, `dist/server.js` 4.67 MB. 조립 루트가 아직 kms 어댑터를 import하지 않아 KMS 코드는 현재 번들에 없다(`GenerateDataKey` 0건). client-kms dist-cjs는 116K이고 smithy를 client-s3와 공유하므로, 연결 뒤 늘어나는 양은 작다고 추정한다(미검증).
- 2주 규칙의 게시일은 직접 조회하지 않았다(메모 기준).
