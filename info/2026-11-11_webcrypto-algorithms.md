# TASK-101 WebCrypto X25519·HPKE 조사 (P-5)

확인일 2026-11-11. 표기: [확인]=1차 출처 직접 확인 / [추정] / [불명].

## 목적
D-024 알고리즘 [제안](ECDH P-256 + HKDF-SHA256 + AES-256-GCM, HPKE base 호환)의 타당성과 X25519 추가 시점 판단.

## 핵심 발견

### 1. 지원 현황 (MDN browser-compat-data, caniuse)
| 기능 | Chrome(데스크톱) | Firefox | Safari / iOS | Edge | Android WebView / Chrome Android |
|---|---|---|---|---|---|
| X25519 (generateKey·deriveBits·deriveKey·import/exportKey) | 133 | 130 | 17.0 / 17.0 | 133 | WebView는 Chrome 미러(BCD "mirror") [추정: 133] |
| Ed25519 | 137 | 129 | 17.0 / 17.0 | 137 | 위와 동일 [추정: 137] |
- [확인] 출처: https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/SubtleCrypto.json , https://caniuse.com/mdn-api_subtlecrypto_generatekey_x25519 , https://caniuse.com/mdn-api_subtlecrypto_generatekey_ed25519 (2026-11-11 열람)
- caniuse는 Chrome Android·Android Browser를 "157", Firefox Android를 "160"으로 표시하나 데스크톱 버전과 불일치 [불명: 표 생성 방식 이슈 추정]. WebView 단독 버전은 caniuse에 없음 [불명]. 실기기 PoC에서 `generateKey({name:"X25519"})` 기능 검출로 확인 필요.
- 글로벌 사용 점유 X25519 약 90.85%, Ed25519 약 90.13% [확인 caniuse]. 즉 약 10%는 미지원 → 폴백 필요.
- 표준 지위: WICG "Secure Curves in WebCrypto" 초안(2026-01-28판)이며 W3C 표준 아님, 구현 의무 없음 [확인] https://wicg.github.io/webcrypto-secure-curves/ . P-256 ECDH는 W3C WebCrypto 본문 알고리즘 [확인] https://www.w3.org/TR/WebCryptoAPI/ .

### 2. non-extractable 키의 IndexedDB 저장
- WebCrypto 명세 §13.5: CryptoKey는 structured clone 직렬화 대상이며 `[[extractable]]` 플래그가 보존된다. IndexedDB 보관을 명세가 상정 [확인] https://www.w3.org/TR/WebCryptoAPI/ .
- Secure Curves 초안: X25519 개인키는 caller의 `extractable` 값을 따르므로 false 가능, 공개키는 항상 extractable [확인].
- X25519 용도는 deriveKey/deriveBits 만. Safari·Firefox·Chrome 각 엔진에서 X25519 non-extractable 키의 IndexedDB 왕복 실동작은 본 조사에서 미실행 [불명 → PoC, P-1 하네스(TASK-002b)에 X25519 항목 추가 권장].

### 3. ECDH P-256 대비
| 항목 | P-256 | X25519 |
|---|---|---|
| 브라우저 지원 | 전 브라우저 오래전부터 [확인: MDN deriveKey "Baseline widely available since 2020-01", ECDH 일반] | Safari 17·FF 130·Chrome 133+ (구형 기기 약 10% 미지원) |
| 구현 안전성 | 공개키 곡선 위 점 검증 필요(WebCrypto가 import 시 검증 [추정]) | 곡선 검증 불필요, 상수시간 설계, 키 32바이트 |
| 공개키 크기 | 65B(비압축) | 32B |
| 규제·감사 호환 | NIST 곡선, FIPS 계열 | RFC 7748. 국내 KCMVP 등 요건 적합성 [불명] |
| 폴리필 | HPKE 라이브러리 모두 지원 | 라이브러리도 가능하나 WebCrypto 미지원 시 순수 JS(비 non-extractable 보장 불가) [추정] |
- 결정적: 미지원 브라우저에서 X25519는 non-extractable 보장이 불가능(JS 구현은 키가 JS 힙에 존재) [추정] → MVP는 P-256.

### 4. HPKE(RFC 9180) 브라우저 구현
- 네이티브 WebCrypto HPKE: **없음** [확인 근거: Chrome "Algorithm Updates in WebCrypto" Intent to Prototype 목록은 ML-KEM·ML-DSA·ChaCha20-Poly1305이며 HPKE 없음; Cloudflare 2026-10 글은 HPKE를 wicg/webcrypto-modern-algos issue #2 의 "논의 중" 항목으로 기술]. https://groups.google.com/a/chromium.org/g/blink-dev/c/KluNhawvzgM , https://blog.cloudflare.com/workers-ml-kem-ml-dsa-support/ . Safari 입장 [불명].
- 라이브러리:
  - `@hpke/core`(hpke-js, 유지자 dajiaji): npm latest 1.10.1, 2026-11-08 게시 [확인 registry.npmjs.org]. WebCrypto만 사용, 무의존. DHKEM(P-256)은 core, X25519는 `@hpke/dhkem-x25519` 별도 패키지. 브라우저 Chrome·Firefox·Edge·Safari 확인 표기. **정식 감사 안 됨** 명시 [확인 README https://github.com/dajiaji/hpke-js]. `generateKeyPair()` 결과의 CryptoKeyPair를 recipientKey로 그대로 받는다 [확인]. `extractable:false` 키로 decap 동작은 README에 없음 [불명 → PoC].
  - `hpke`(panva): npm latest 1.1.8, 2026-10-29 [확인 registry.npmjs.org]. P-256·X25519 KEM, HKDF-SHA256/384/512, AES-GCM, 무의존, 브라우저 지원 표기, 감사·non-extractable 언급 없음 [확인 https://cdn.jsdelivr.net/npm/hpke@1.1.7/README.md].
  - 두 라이브러리 모두 활발히 유지 중. 선택 기준은 PoC에서 non-extractable P-256 개인키 decap 성공 여부 [추정 가능하나 미검증].

### 5. P-256 봉투 암호화 표준 구성 권고 [추정, RFC 9180 기준 설계 제안]
- 가장 안전한 길: HPKE base 모드를 그대로 쓴다. kem_id 0x0010 DHKEM(P-256, HKDF-SHA256), kdf_id 0x0001 HKDF-SHA256, aead_id 0x0002 AES-256-GCM(0x0002 = AES-256-GCM, AES-128-GCM은 0x0001). 래핑마다 임시 키쌍(라이브러리가 생성), 출력 `enc(65B)|ct`.
- `info` = `"bz1-wrap"|tenant_id|dek_id|수신 device_id`, 래핑 AAD = `"bz1"|tenant_id|dek_id|"dek_wrap"` 식으로 컨텍스트 바인딩(데이터 봉투 AAD와 필드 타입 분리) — 래핑본 재사용·치환 방지.
- 직접 구현 시: 임시 ECDH P-256 → deriveBits 256 → HKDF-SHA256(salt = 임시공개키||수신공개키 또는 빈 값, info = 위 컨텍스트) → AES-256-GCM(12B 랜덤 IV 또는 HPKE 방식 nonce, AAD). ECDH 결과를 그대로 AES 키로 쓰지 않는다. RFC 9180 Appendix A 테스트 벡터로 골든 벡터 구성.
- 수신자 개인키는 `generateKey({name:"ECDH",namedCurve:"P-256"}, false, ["deriveBits"])`, 공개키는 raw 내보내 서버 등록.
- 저장 필드: `alg`(예 `hpke-p256-sha256-aes256gcm`), 공개키 지문(SHA-256), `enc`, `ct`.

## 결론
- **MVP 곡선 추천: ECDH P-256 (HPKE base, DHKEM P-256)**. 근거: 전 브라우저·웹뷰 지원, non-extractable 보장 유지, 라이브러리 성숙. X25519는 지원 가능 클라이언트에 한해 `alg` 값으로 추가(옵션).
- **교체 마이그레이션 부담(P-256 → X25519 등)**: 데이터 암호문·DEK는 불변(D-013: DEK 단위 래핑). 바뀌는 것은 기기 키쌍(기기별 신규 키 생성 불가피)과 `data_key_wrap`. 절차 = 새 알고리즘 키쌍 생성 → 기존 활성 기기가 자기 래핑본 복호 → 새 공개키로 재래핑(기기 추가 절차와 동일). 개인키 자체는 변환 불가. 기기당 재등록 1회 + 배치 재래핑; 본문 재암호화 없음. `alg`를 처음부터 컬럼·봉투 헤더에 두면 점진 이행 가능.

## 막힌 점
없음(로그인·결제 무관). 미실행: 실기기·브라우저 실동작 검증.

## 권장 다음 조사
1. PoC: P-256·X25519 non-extractable 개인키 IndexedDB 왕복 + hpke-js/panva decap (Safari 17·18, iOS WKWebView, Android WebView, Firefox).
2. KCMVP·국내 규제상 곡선 요건 확인(법률·보안 검토).
3. Safari의 modern-algos HPKE 입장 모니터링(스펙 이슈 #2).
