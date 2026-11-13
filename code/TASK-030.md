# TASK-030 구현 메모: packages/crypto-core

## 변경 파일
- 신규 `packages/crypto-core/**`: `package.json`, `tsconfig.json`, `README.md`, `src/{index,errors,bytes,hpke,device-key,data-key,envelope}.ts`,
  `test/{crypto-core,golden,rfc9180}.test.ts`, `test/helpers.ts`, `test/vectors/{rfc9180-base-p256-sha256-aes256gcm,golden-envelope-v1}.json`,
  `scripts/{gen-golden.mjs,chrome-page.ts,chrome-cross-decrypt.mjs}`
- `pnpm-lock.yaml`(crypto-core importer + `@hpke/core`·`@hpke/common` 2개 패키지 추가만)
- 루트 설정(vitest/eslint/tsconfig.base) **변경 없음**. 기존 include 패턴(`packages/*/test/**`)으로 테스트가 잡힌다.

## 의존성(정확 고정)
- `@hpke/core` 1.9.0 (2026-03-08 출시). 1.10.0(11-03)·1.10.1(11-08)은 출시 2주 미만이라 제외.
- `@hpke/common` 1.10.1 (2026-03-12): core 1.9.0 의 `^1.10.0` 의존이 최신 1.13.0(11-07, 2주 미만)으로 풀리는 것을 막으려고 **직접 의존으로 고정**(pnpm preferred version 으로 core 도 1.10.1 사용, lockfile 확인). src 에서 import 하지는 않는다.
  - 대안이던 `--config.minimum-release-age` 설치는 기존 lockfile 의 다른 패키지가 정책 위반으로 걸려 실패 → 쓰지 않음.
- devDependency `vite` 8.3.8(apps/web 과 같은 버전, 이미 lockfile 에 있어 새 다운로드 없음): Chrome 교차 검증 스크립트의 번들·TS 로딩용. 새 브라우저 의존성(Playwright 등) 없음.

## 라이브러리 선택 근거
- `@hpke/core`: WebCrypto 위에서 동작(브라우저·Node 공용), RFC 9180 전체 모드 구현, 의존성은 `@hpke/common` 하나(그쪽은 의존 0).
  직접 구현(HKDF LabeledExtract/Expand, KEM, 키 스케줄)도 가능하나 라벨·suite_id·nonce 계산 실수 위험이 더 크고, 라이브러리도 공식 벡터로 검증되므로 라이브러리를 택함.
- 확인한 동작: `decap`에 CryptoKeyPair 를 주면 공개키를 그대로 쓴다. CryptoKey(개인키)만 주면 `exportKey('jwk')`로 공개키를 유도하려다 non-extractable 에서 폴백 경로를 탄다 → **항상 키쌍으로 전달**(data-key.ts).
- `@hpke/common`의 `import("crypto")` 폴백(Node ≤18 전용)이 있어 브라우저 번들 시 `crypto` external 필요(README 기재). apps/web(TASK-031) 번들 때 확인 필요.

## 설계 판단
- 개인키 비노출: `DeviceKeyPair = { alg, privateKey: CryptoKey, publicKey: CryptoKey }`(타입 테스트 `expectTypeOf`로 고정). 개인키 바이트를 다루는 API 없음.
- DEK 원문 은닉: `DataKey`는 `{ id }`(frozen)만, 원문·AES CryptoKey(non-extractable)·사용 횟수는 모듈 내부 `WeakMap`. HPKE seal 에 원문이 필요해 메모리에는 존재한다(불가피).
- **언래핑한 DEK 는 읽기·재래핑 전용**(`DEK_READ_ONLY`): DEK 는 쓰기 배치 1회용(D-013)이고 이전 사용 횟수를 알 수 없으므로 새 암호화를 막는다. 다른 레코드에서 복사하는 경우는 암호문 바이트를 그대로 복사.
- 본문 복호화: 헤더 `dek_id`·`field_type_id`를 호출자 기대값과 비교(`CONTEXT_MISMATCH`) 후 기대값으로 AAD 구성. 칸 바꿔치기(다른 field 의 암호문 붙여넣기)를 막는다.
- AAD/info 인코딩: uuid 는 16바이트, field_type_id 는 1바이트(헤더와 동일), 모든 요소 고정 길이라 구분자 없음. 래핑 info 와 aad 는 같은 바이트.
- 오류: `CryptoCoreError{code}` 하나, 고정 메시지, `cause` 미부착(WebCrypto/HPKE 오류 원문도 버림).
- 형식 병행: `readEnvelopeHeader`가 fmt_version→alg_id 순으로 판별. 현재 v1·alg 1 만 허용. 래핑 alg 는 `WRAP_ALGS` 목록.
- `importDevicePublicKey`는 내부용(공개 export 아님). 공개키 지문(`public_key_sha256`)은 범위 밖이라 넣지 않음(TASK-031 에서 SHA-256 한 줄).

## 검수 보완(review/2026-11-13_TASK-030.md §4)
- R1 `disposeDataKey(dek)`: WeakMap 의 원문 `raw`를 `fill(0)` 후 삭제, WeakSet 으로 폐기 표시 → 이후 사용 `DEK_DISPOSED`(다시 호출은 무시).
  `rewrapDek`는 중간 DEK 를 finally 에서 폐기. unwrap 의 `raw`는 HPKE open 결과 ArrayBuffer 위 뷰라 그 버퍼가 0이 된다.
  한계: WebCrypto 내부 AES CryptoKey 사본, @hpke/core 내부 임시 버퍼는 지울 수 없음(GC). README 기재.
- R2 `assertNonExtractable`: `unwrapDek`(→`rewrapDek`), `exportDevicePublicKey`에서 `privateKey.extractable !== false`면 `PRIVATE_KEY_EXTRACTABLE`.
  테스트 헬퍼 `deriveTestDevice`는 @hpke/core 파생 키(extractable)를 pkcs8 → `importKey(..., false, ['deriveBits'])`로 재import. 공개 API 우회 경로 없음.
  거부 테스트용 `deriveExtractableTestKeyPair`(test 전용).
- R3 `package.json` `"test": "vitest run --root ../.. packages/crypto-core/"` → 28개 실행.
- R9 Node export 거부: `DOMException` + 이름 단언. **Node 22.14 실제 이름은 `InvalidAccessException`**(표준·Chrome 은 `InvalidAccessError`) → 둘 중 하나로 단언. 'raw' 형식은 의미가 약해 제외(pkcs8·jwk).

## [제안] 값
- **`MAX_ENCRYPTIONS_PER_DEK = 4096`**(schema 에 상한 없음).
  근거: 랜덤 96bit nonce 충돌 확률 ≈ n²/2^97 → 4096 회에서 약 2^-73(NIST SP 800-38D 의 2^32 한도보다 훨씬 보수적). 실제 목적은 DEK 하나가 덮는 범위(유출·파기 단위) 제한.
  쓰기 배치 1회(고객 1건 수 필드, 청구 1건)에는 충분하고, 엑셀 일괄 등록(고객 ~1000명 × 필드 4개 수준)이 한 배치에 들어간다. 그 이상은 호출자가 DEK 를 새로 만든다.
  상한은 메모리상 `DataKey` 객체 단위로 센다(같은 id 로 createDataKey 를 다시 부르면 별개 DEK 이므로 id 재사용은 호출자 책임).

## 검증(실행함)
- `pnpm lint` / `pnpm format:check` / `pnpm typecheck` / `pnpm test` 모두 통과(전체 13 파일 215 테스트, crypto-core 3 파일 28 테스트(보완 후)).
- RFC 9180 벡터: cfrg/draft-irtf-cfrg-hpke 커밋 5f503c56 의 test-vectors.json(sha256 61fc662f…) 에서 mode 0 / kem 16 / kdf 1 / aead 2 항목 발췌. RFC 9180 부록 A 본문에는 P-256 + AES-256-GCM 조합이 없어(A.3 은 AES-128-GCM) 공식 JSON 을 사용. pkRm·enc·ct(seq 0~2)·open 일치.
- `node scripts/gen-golden.mjs` 2회 실행 시 바이트 동일(sha1 1acdff49…).
- Chrome 교차: `pnpm --filter @bozone/crypto-core test:chrome` → Node v22.14.0 / HeadlessChrome 157, 6항목 PASS(보완 후 재실행 포함)(골든·Node 봉투 Chrome 복호화, Chrome 봉투 Node 복호화, Chrome 개인키 extractable=false·export `InvalidAccessError`).

## 남은 이슈·미결
- N29 가 B/C 로 결정되면 `wrapDek`/`unwrapDek` 수신자 모델 변경(Q-P9).
- X25519(`hpke-x25519-…`) 미구현 → TASK-101 결과 후 `WRAP_ALGS` 추가.
- 파일(첨부) 64KiB 청크 봉투는 범위 밖(schema §1-1 [제안], TASK-065 등에서).
- 래핑 info·AAD 형식("bzw1"|…)은 schema [제안] 그대로 구현 — 확정 시 골든 파일이 형식 기준이 된다. TASK-035 반박 검토 대상.
- Safari·모바일 WebView 교차 확인은 미검증(로컬 Chrome 만).
