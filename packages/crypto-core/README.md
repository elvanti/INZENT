# @bozone/crypto-core

브라우저·Node 22 공용 암호 코어(TASK-030). WebCrypto(`globalThis.crypto.subtle`)와 `@hpke/core`만 쓴다. Node 전용 모듈을 import 하지 않는다(`scripts/` 제외).
근거: `plan/decisions.md` D-024, `plan/schema.md` §1-1·§1-2·§3-2, 다중 기기는 N29 잠정 A(기기별 키쌍 + DEK 다중 래핑).

## API (`src/index.ts`)

| 함수 | 설명 |
|---|---|
| `generateDeviceKeyPair(alg?)` → `DeviceKeyPair` | 기기 키쌍. ECDH P-256, 개인키 `extractable:false`. 타입은 `{ alg, privateKey: CryptoKey, publicKey: CryptoKey }`만 노출 |
| `exportDevicePublicKey(pair)` → `Uint8Array` | 공개키 raw 65B(`device_key.public_key`) |
| `createDataKey(id)` → `DataKey` | 쓰기 배치용 새 DEK(AES-256-GCM 32B). `id`는 `app.data_key.id`(호출자가 UUIDv7 등으로 정함) |
| `wrapDek(dek, {deviceKeyId, alg, publicKey}, {tenantId})` → `WrappedDek` | 기기 공개키로 DEK 래핑. 결과 `{ alg, enc, wrappedDek }` = `data_key_wrap` 의 `alg`·`enc`·`wrapped_dek` |
| `unwrapDek(wrapped, {deviceKeyId, keyPair}, {tenantId, dataKeyId})` → `DataKey` | 내 기기 래핑본 풀기. 결과 DEK 는 **읽기·재래핑 전용** |
| `rewrapDek(wrapped, myDevice, ctx, newRecipient)` → `WrappedDek` | 기기 추가: 풀고 새 기기에 다시 래핑. 본문은 그대로 |
| `encryptField(dek, {tenantId, fieldTypeId}, plaintext)` → 봉투 | 본문 봉투 생성. DEK 당 `MAX_ENCRYPTIONS_PER_DEK`(4096)회까지 |
| `decryptField(dek, {tenantId, fieldTypeId}, envelope)` → 평문 | 봉투 복호화 |
| `readEnvelopeHeader(envelope)` | 헤더만 해석(서버 측 헤더 검사용, 복호화 없음) |
| `disposeDataKey(dek)` | DEK 폐기: 모듈이 가진 원문 바이트를 0으로 채우고 참조 삭제. 이후 사용은 `DEK_DISPOSED`. `rewrapDek`는 중간 DEK 를 스스로 폐기 |

개인키를 받는 함수(`unwrapDek`, `rewrapDek`, `exportDevicePublicKey`)는 `privateKey.extractable !== false`이면 `PRIVATE_KEY_EXTRACTABLE`로 거부한다.
`disposeDataKey`의 한계: WebCrypto 내부의 AES `CryptoKey` 사본과 `@hpke/core`가 seal·open 중 만든 임시 버퍼는 JS 에서 0으로 채울 수 없다(참조 해제 후 GC 에 맡김).

`DataKey` 객체에는 `id`만 있다. DEK 원문은 모듈 내부 `WeakMap`에만 있어 로그·`JSON.stringify`·인스펙터에 나오지 않는다.
평문·DEK는 `Uint8Array`로 주고받는다(문자열 인코딩은 호출자 몫).

## 형식

**래핑**: 스위트 `hpke-p256-sha256-aes256gcm` = RFC 9180 base 모드, DHKEM(P-256, HKDF-SHA256) / HKDF-SHA256 / AES-256-GCM.
HPKE `info`와 `aad`에 같은 바이트 `"bzw1" | tenant_id(16) | data_key_id(16) | device_key_id(16)`(schema §3-2 [제안]).
`enc` 65B, `wrapped_dek` 48B(DEK 32 + tag 16).

**본문 봉투(`app.enc_blob`, fmt_version 1)** — schema §1-1 그대로:

```
0  2  magic "BZ"      3  1  alg_id (1 = AES-256-GCM)   21 12 nonce(랜덤)
2  1  fmt_version=1   4  1  field_type_id              33 n  ciphertext, 끝 16B GCM tag
                      5  16 dek_id(uuid 바이트)
AAD = "bz1"(3) | tenant_id(16) | dek_id(16) | field_type_id(1)   (고정 길이라 구분자 불필요)
```

복호화 시 헤더 `dek_id`·`field_type_id`가 `dek.id`·`ctx.fieldTypeId`와 다르면 `CONTEXT_MISMATCH`(다른 칸 암호문 바꿔치기 방지), AAD·본문이 다르면 `DECRYPT_FAILED`.

## 오류

모두 `CryptoCoreError`(`code` 필드). 메시지는 코드별 고정 문구이고 입력값·평문·키를 담지 않으며 `cause`도 붙이지 않는다.
`UNKNOWN_ALG`(래핑 alg), `UNKNOWN_ALG_ID`, `UNKNOWN_FMT_VERSION`, `MALFORMED`, `INVALID_INPUT`, `CONTEXT_MISMATCH`, `DECRYPT_FAILED`, `UNWRAP_FAILED`, `DEK_READ_ONLY`, `DEK_USAGE_LIMIT`, `DEK_DISPOSED`, `PRIVATE_KEY_EXTRACTABLE`.
`hpke-x25519-sha256-aes256gcm`은 schema CHECK 에 있지만 아직 미구현이라 `UNKNOWN_ALG`(TASK-101).

## 형식 버전 병행

새 fmt_version·alg_id·래핑 alg 를 추가할 때: 복호화는 구·신 모두 받고 쓰기만 신 버전으로 바꾼다(schema §1-2).
`test/vectors/golden-envelope-v1.json`은 **수정하지 않는다**. 새 형식은 새 골든 파일을 추가하고, v1 골든 테스트는 계속 통과해야 한다.

## 테스트·실행

- 단위·골든: 루트에서 `pnpm test`(vitest, Node 22) 또는 이 패키지만 `pnpm --filter @bozone/crypto-core test`(루트 vitest 설정 사용).
  - 테스트 헬퍼 `deriveTestDevice`는 고정 ikm 키를 pkcs8 로 내보낸 뒤 extractable:false 로 다시 import 한다(공개 API 검사를 그대로 통과).
  - `test/rfc9180.test.ts`: RFC 9180 공식 벡터(cfrg test-vectors.json 발췌, 출처·해시는 JSON `source` 필드).
  - `test/golden.test.ts`: 우리 형식 골든. `node packages/crypto-core/scripts/gen-golden.mjs`로 재생성(입력 고정이라 바이트 동일, src 를 쓰지 않는 독립 생성기).
- **Node ↔ Chrome 교차 복호화**(로컬 수동, CI 미포함):
  ```
  pnpm --filter @bozone/crypto-core test:chrome
  # 다른 경로의 Chrome: CHROME=/path/to/chrome pnpm --filter @bozone/crypto-core test:chrome
  ```
  vite 로 `scripts/chrome-page.ts`를 번들 → 127.0.0.1 임시 서버 → headless Chrome 이 골든·Node 봉투를 복호화하고 자체 봉투를 만들어 POST → Node 가 그것을 복호화. 모든 항목 `PASS`면 종료 코드 0.
- 번들러 주의: `@hpke/common`에 Node 18 이하용 `import("crypto")` 폴백이 있다(현대 런타임에서는 실행되지 않음). 브라우저 번들 시 `crypto`를 external 로 둔다.
