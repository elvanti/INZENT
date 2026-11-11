# 기기 보관 키 영속성 PoC

갱신: 2026-11-11 / 작성: debugger / 관련 결정: N24(기기 보관 키 + 복구 없음), D-002, D-011

브라우저에서 만든 non-extractable 개인키를 IndexedDB에 보관했을 때, 브라우저·PWA·웹뷰별로 그 키가 **언제까지 살아남는지** 확인하는 하네스다. 키가 사라지면 그 키로 암호화한 민감정보는 복구할 수 없으므로(N24), 환경별 유실 조건을 실기기로 확인해야 한다.

## 구성

| 파일 | 내용 |
|---|---|
| `index.html`, `poc.js` | 의존성 없는 정적 페이지. 열면 자동으로 검사한다 |
| `hpke-min.js`, `hpke-vectors.js` | WebCrypto만으로 만든 최소 HPKE(RFC 9180 base)와 RFC 부록 A.3.1 수신 측 벡터(RFC 원문에서 추출) |
| `run-headless.mjs` | 데스크톱 Chrome 헤드리스 실행 도우미(Node 22+, CDP) |
| `manifest.webmanifest`, `icon-*.png` | 홈 화면 설치(PWA) 칸 검증용. 서비스 워커는 없다 |
| `results/` | 실제 실행 결과 JSON |

## 페이지가 하는 일

| 항목 | 동작 |
|---|---|
| (a) 키 생성·보관 | ECDH P-256 키쌍을 `extractable: false`로 생성해 `CryptoKey` 그대로 IndexedDB에 저장 |
| (b) 재방문 복호화 | 생성 때 공개키로 만든 봉투 암호문을 방문할 때마다 개인키로 복호화하고 평문 해시를 대조 |
| (c) export 거부 | 개인키에 `exportKey('pkcs8')`, `exportKey('jwk')`를 시도해 거부되는지 기록 |
| (d) 저장소 상태 | `navigator.storage.persisted()`, `estimate()`를 매번 기록. `persist()`는 버튼(또는 `?persist=1`)으로만 요청 |
| (e) 표시 | 최초 생성 시각, 직전·이번 성공 시각, UA, standalone(PWA) 여부, RN WebView 여부 |
| (f) JSON | 화면 아래에 전체 결과를 JSON으로 출력, "결과 JSON 복사" 버튼 |

`persist()`를 자동으로 부르지 않는 이유: 영구 저장이 허용되면 브라우저의 자동 삭제 대상에서 빠져 시험 조건이 달라진다. 요청하지 않은 상태와 요청한 상태를 따로 시험할 수 있게 했다.

**키 유실 감지**: 키 ID와 생성 시각을 localStorage에도 남긴다. IndexedDB만 지워진 경우 화면에 "키 유실 감지"가 뜨고 JSON의 `lossDetected`에 이전 키 ID가 남는다. 두 저장소가 함께 지워지면(사이트 데이터 삭제, Safari 자동 삭제 등) "첫 방문"으로 보이므로, 이때는 **키 ID와 최초 생성 시각이 지난 기록과 달라졌는지**로 판정한다.

### 스키마 2 추가 항목 (2026-11-11, `schemaVersion: 2`, 기존 필드는 그대로)

| 항목 | 동작 | JSON |
|---|---|---|
| (g) 곡선 나란히 | P-256과 X25519 각각 non-extractable 키쌍 생성 → IndexedDB 저장 → 재방문 시 로드 → 저장해 둔 상대 공개키와 `deriveBits` → 생성 때 결과 해시와 대조, `exportKey` 거부 확인. 생성이 거부되면 `status=unsupported`(오류 아님) | `deriveProbes["P-256"\|"X25519"]`: `status`(`ok`/`unsupported`/`fail`), `state`, `keyId`, `deriveBitsOk`, `lossDetected` |
| (h) HPKE RFC 벡터 | RFC 9180 A.3.1(P-256·HKDF-SHA256·**AES-128-GCM**) 수신 측: decap 공유 비밀, 키 스케줄 `key`·`base_nonce`, seq 0·1·255 복호화를 RFC 값과 대조. 벡터 개인키는 JWK import(이 환경에서는 `extractable=false`로도 import됨, `vectorKeyImportExtractable`) | `hpke.rfcVector` |
| (i) HPKE 자체 왕복 | 새 non-extractable P-256 키로 AES-128·AES-256 양쪽 seal→open. **RFC 9180에는 AES-256-GCM 벡터가 없다**(해당 KEM의 부록은 AES-128-GCM·ChaCha20-Poly1305 등). AES-256 경로는 벡터 미검증, 자체 왕복만 확인 | `hpke.selfRoundtrip` |
| (j) HPKE non-extractable 왕복 | 수신 키(non-extractable)와 AES-256-GCM 봉투를 IndexedDB에 저장, 재방문 때 decap→복호화 | `hpke.persistedKey` |

(g)(j)는 'IndexedDB 왕복 후 non-extractable 키로 되는가', (h)는 '구현이 RFC와 맞는가'를 따로 본다. 둘을 섞어 판정하지 않는다.

**범위 밖(후속 과제)**: `@hpke/core`·hpke-js 라이브러리가 non-extractable `CryptoKey`를 받아 decap하는지는 이 페이지로 확인할 수 없다(외부 라이브러리 미포함 원칙). 후속 과제로 별도 PoC가 필요하다(TASK-101 후속). 이 페이지의 (h)(j)는 "WebCrypto 프리미티브만으로 non-extractable 수신 키 decap이 가능하다"까지만 보인다.

판정에 쓰는 JSON 필드: `schemaVersion`, `deriveProbes`, `hpke`, `key.state`(`created`/`loaded`/`overwritten`), `key.keyId`, `key.createdAt`, `decrypt.ok`, `exportAttempt`, `lossDetected`, `storage`, `timeline`.

## 알고리즘 선택: ECDH P-256

- `plan/decisions.md` D-002의 키 계층이 "사용자 X25519 키쌍 + 배치 DEK 봉투"다. ECDH P-256은 같은 구조(임시 키쌍 → 공유 비밀 → HKDF → KEK → DEK 래핑)를 그대로 쓰므로, 나중에 곡선 이름만 바꾸면 된다. RSA-OAEP는 봉투 형식 자체가 달라진다.
- 모바일에서 키 생성이 빠르고 공개키가 65바이트로 작다. RSA는 2048비트 이상 키 생성이 저사양 기기에서 느리다.
- X25519를 바로 쓰지 않은 이유: WebCrypto의 X25519는 지원 시점이 브라우저마다 달라 구형 기기에서 생성 자체가 실패할 수 있다. 이 PoC의 대상은 저장소 영속성이라 지원 범위가 넓은 P-256으로 시험하고, X25519 지원 여부는 `support.x25519`로 함께 기록한다.
- 영속성은 알고리즘과 무관할 것으로 본다(추정). IndexedDB가 `CryptoKey`를 structured clone으로 보관하는 방식은 알고리즘에 따라 달라지지 않는다.

봉투 구성: 임시 ECDH 키쌍 → `deriveBits` → HKDF-SHA256 → AES-GCM KEK → 무작위 DEK를 `wrapKey` → DEK로 평문 AES-GCM 암호화. 암호화는 공개키만 쓰고 복호화만 기기 개인키를 쓴다.

## 실행

### 로컬 (데스크톱)

```sh
cd test/poc/webcrypto-key-persistence
python3 -m http.server 8765 --bind 127.0.0.1
# 브라우저에서 http://localhost:8765/
```

`localhost`는 secure context라 HTTP로도 `crypto.subtle`이 동작한다. `file://`로 열면 안 된다.

### 실기기 (HTTPS 필요)

LAN IP(`http://192.168.x.x`)는 secure context가 아니라 `crypto.subtle`이 없다. 그리고 저장소는 **origin 단위**라서, 주소가 바뀌면 다른 저장소가 된다.

| 방법 | 용도 | 주의 |
|---|---|---|
| 고정 주소 정적 호스팅 (Vercel 등) | **7일 미사용, 앱 재설치 등 며칠 걸리는 시나리오** | 시험 기간 동안 같은 주소를 유지해야 한다. 공개 URL이 생기므로 배포는 Master·devops 판단 |
| `cloudflared tunnel --url http://localhost:8765` | 새로고침·재시작 같은 당일 시나리오 | 실행할 때마다 주소가 바뀌고, 터널을 끄면 접속이 끊긴다. 이 머신에 cloudflared 설치돼 있음 |

실제 서비스도 Lightsail 단계에서 도메인이 붙으므로(D-012), 최종 확인은 그 도메인에서 한 번 더 해야 한다.

## 실기기 시험 순서와 체크리스트

우선순위 출처: `info/2026-11-11_storage-eviction.md` §4(번호는 그 문서 기준). 사람이 실기기에서 실행한다(미실행). 단계마다 JSON을 복사해 `results/<환경>_<시나리오>.json`으로 저장하고, 아래 칸에 날짜·기기·OS 버전을 적는다. 매 단계에서 `deriveProbes.X25519.status`(`unsupported`는 정상 기록)와 `hpke.*`도 함께 본다.

시나리오 정의: S0 첫 방문 / S1 새로고침 / S2 앱 재시작·기기 재부팅 / S3 7일 미사용 / S4 사이트 데이터 삭제 / S5 앱 재설치 / S6 persist 요청 후 S3. S3은 `persist()`를 **요청하지 않은** 상태로 먼저 하고, S4·S5는 키를 잃으므로 맨 뒤에 한다.

### ① iOS 홈 화면 PWA: 8일 미사용 + Safari 탭과 저장소 분리 (최우선)
- [ ] 기기·iOS 버전: ________ 시험자: ______
- [ ] Safari **탭**에서 열어 S0. keyId(`key.keyId`, `deriveProbes.*.keyId`, `hpke.persistedKey.keyId`) 기록. 날짜: ______
- [ ] 홈 화면에 추가 → PWA로 열기. `env.standalone=true` 확인, S0. 날짜: ______
- [ ] 분리 확인: PWA의 keyId가 탭의 keyId와 **다른가**(`created`면 분리). 결과: ______
- [ ] PWA S1, S2(앱 종료·기기 재부팅 각 1회). 날짜: ______
- [ ] S3: 8일 이상 PWA를 열지 않음(Safari 자체는 평소대로 사용). 마지막 방문 ______ → 재방문 ______. `loaded`·keyId 동일·`daysSincePreviousSuccess`≥7? ______
- [ ] 같은 기간 PWA의 X25519·HPKE 항목도 `loaded`·`ok`? ______

### ② iOS Safari 탭: 7일 삭제 재현과 persist 후 면제 여부
- [ ] 기기·iOS 버전: ________ (① 탭 키와 별개로 새 S0를 하거나 ①의 탭 기록을 재사용). 날짜: ______
- [ ] S3 기준선(`persist()` 미요청): 8일 이상 미접속 후 재방문. 유실(`lossDetected` 또는 새 keyId)? ______
- [ ] 새 S0 후 "영구 저장 요청" 버튼 → `storage.persisted`·`granted` 기록: ______
- [ ] S6: 위 상태로 8일 이상 미접속 후 재방문. 키 유지? ______
- [ ] "교차 사이트 추적 방지"를 끈 상태의 S3(선택, 별도 키). 결과: ______

### ⑥ Android Chrome·PWA
- [ ] 기기·Android·Chrome 버전: ________ 날짜: ______
- [ ] 탭 S0~S2, `persisted()` 값과 `persist()` 허용 여부: ______
- [ ] PWA(홈 화면 설치) S0~S2, `persisted()`: ______ 탭과 keyId 공유 여부: ______
- [ ] 저장 공간 압박(여유 공간을 크게 줄인 뒤) 후 재방문. 키 유지? ______
- [ ] S3 7일 미사용(`persist()` 미요청 / 요청 후 각각): ______

### ⑦ 삭제 경로별 (키가 사라지는 것이 정상. 어느 경로가 지우는지 기록)
- [ ] 방문 기록 삭제: 키 유무 ______ 날짜: ______
- [ ] 사이트 데이터 삭제(브라우저 설정 화면): 키 유무 ______
- [ ] 시크릿·비공개 탭: 새로고침·재방문 시 키 유무 ______
- [ ] PWA 삭제 후 재설치(S5): ______
- [ ] 두 저장소(IndexedDB·localStorage)가 함께 지워지면 '첫 방문'으로 보임. 이전 keyId·최초 생성 시각을 적어 둔 값과 비교: ______

③④⑤(웹뷰·백업 복원)는 TASK-034 범위다. 데스크톱 Safari·Firefox·Edge는 우선순위 밖이며 시간이 되면 S0~S2만 한다.

### 시나리오 상세(참고)

S3은 `persist()`를 **요청하지 않은** 상태로 먼저 한다. S4·S5는 키를 잃는 시나리오이므로 맨 뒤에 한다.

환경별로 특히 볼 것(문헌 기준 예상이며 이 PoC로 확인해야 한다):
- **iOS Safari 탭**: Safari는 7일간 사용자 상호작용이 없는 사이트의 스크립트 저장소(IndexedDB 포함)를 지우는 정책이 있다. S3이 핵심이다.
- **iOS 홈 화면 PWA**: 위 7일 정책에서 제외된다고 알려져 있고, 저장소가 Safari 탭과 분리된다. 탭에서 만든 키가 PWA에서 보이는지(키 ID 비교)도 기록한다.
- **Android Chrome / PWA**: 저장 공간이 부족할 때 삭제될 수 있다. `storage.persisted`와 `persist()` 허용 여부를 본다.
- **Expo 웹뷰**: 웹뷰 저장소는 앱 컨테이너에 속해 브라우저와 분리된다. 앱 삭제 시 함께 지워질 것으로 예상한다(S5).

## Expo react-native-webview 절차 (앱이 아직 없어 절차만)

1. 페이지를 고정 HTTPS 주소에 올린다.
2. 최소 Expo 앱을 만들고 화면 하나에 `<WebView source={{ uri: 'https://<고정 주소>/' }} />`만 둔다. `incognito`는 쓰지 않는다(쓰면 저장소가 남지 않는다). Android는 `domStorageEnabled`가 켜져 있는지 확인한다.
3. Expo Go가 아니라 **개발 빌드**(`expo prebuild` 후 기기 설치)로 시험한다. 저장소가 앱 컨테이너에 묶이므로 실제 배포 형태와 같아야 한다(D-011).
4. S0~S5를 수행한다. 추가로 **앱 업데이트(같은 번들 ID로 덮어 설치)** 후 키 유지 여부를 기록한다.
5. JSON에서 `env.reactNativeWebView=true`, `env.isSecureContext=true`인지 먼저 확인한다. 복사 버튼이 막히면 JSON을 길게 눌러 선택해 복사한다.

## 결과 기록

표기: ✅ 유지 / ❌ 유실 / ⚠️ 조건부 / 미검증. 칸마다 기기·OS 버전과 날짜를 적는다.

| 환경 | S0 생성 | S1 새로고침 | S2 재시작 | S3 7일 미사용 | S4 데이터 삭제 | S5 재설치 | S6 persist 후 |
|---|---|---|---|---|---|---|---|
| 데스크톱 Chrome 157 (macOS, 헤드리스) | ✅ | ✅ | ✅ | 미검증 | ❌ 유실(예상대로) ※ | 해당 없음 | `persist()`=false, 7일은 미검증 |
| 데스크톱 Safari (macOS) | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 해당 없음 | 미검증 |
| iOS Safari 탭 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 해당 없음 | 미검증 |
| iOS 홈 화면 PWA | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 |
| Android Chrome | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 해당 없음 | 미검증 |
| Android PWA | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 |
| Expo 웹뷰 iOS | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 |
| Expo 웹뷰 Android | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 | 미검증 |

※ 브라우저 설정 화면이 아니라 스크립트로 IndexedDB를 지운 것(05)과 페이지의 "전체 삭제" 버튼(08)으로 확인했다. 설정 화면의 "사이트 데이터 삭제"는 미검증이다.

### 2026-11-11 데스크톱 Chrome 실행 결과

환경: macOS, Google Chrome 157.0.8103.50, `--headless=new`, 전용 프로필, `http://localhost:8765`. 실행마다 Chrome 프로세스를 새로 띄웠으므로 02 이후는 모두 "브라우저 재시작 후"다. 원본은 `results/desktop-chrome-headless_*.json`.

| 실행 | 화면 판정 | `key.state` / 키 ID | 복호화 | export | 비고 |
|---|---|---|---|---|---|
| 01 첫 방문 | 첫 방문 | `created` / 63f2d050fb0fd24e | ✅ | pkcs8·jwk 모두 `InvalidAccessError` | `extractable=false`, `persisted=false` |
| 02 재시작 후 | 키 유지됨 (2번째) | `loaded` / 63f2d050fb0fd24e | ✅ | 거부 | 생성 시각 동일 |
| 03 `?persist=1` | 키 유지됨 (3번째) | `loaded` / 63f2d050fb0fd24e | ✅ | 거부 | `persist()` → `granted=false`, `persisted=false` |
| 04 재방문 | 키 유지됨 (4번째) | `loaded` / 63f2d050fb0fd24e | ✅ | 거부 | |
| 05 IndexedDB만 삭제 | 키 유실 감지 | `created` / 12d4977a6bc389ed | ✅ | 거부 | `lossDetected.previousKeyId=63f2d050fb0fd24e` |
| 06 덮어쓰기 버튼 | 새 키로 덮어썼습니다 | `overwritten` / 54f5c93393815afe | ✅ | 거부 | |
| 07 재시작 후 | 키 유지됨 (2번째) | `loaded` / 54f5c93393815afe | ✅ | 거부 | |
| 08 전체 삭제 버튼 | 첫 방문 | `created` / f3b29776551b0087 | ✅ | 거부 | `lossDetected=null`, persist 기록도 지워짐 |

8회 모두 `errors=[]`, 콘솔 오류 없음, `support.x25519=true`.

이 실행으로 확인하지 못한 것:
- **"결과 JSON 복사" 버튼의 클립보드 동작**: 헤드리스에서는 확인하지 못했다. JSON 출력 자체는 확인했다.
- **PWA 설치 가능 여부**: manifest와 아이콘은 넣었지만 실제 설치는 해 보지 않았다.
- 헤드리스 Chrome의 `persist()=false`는 일반 창과 다를 수 있다(Chrome은 사이트 참여도·설치 여부로 자동 판정).
- Safari, 모바일, 웹뷰 전부.

### 2026-11-11 스키마 2 데스크톱 Chrome 실행 결과 (신규 항목)

실행: `node run-headless.mjs results/<이름>.json <프로필 디렉터리> [URL]`(Chrome 157, `--headless=new`, 전용 프로필, `python3 -m http.server 8765`). `chrome --dump-dom`은 load 직후 DOM만 덤프해 비동기 검사 결과가 비어 있으므로 쓰지 않는다. 원본은 `results/desktop-chrome-headless_schema2_*.json`(01 첫 방문, 02 브라우저 재시작 후, 03 `?persist=1`). 3회 모두 `errors=[]`.

| 항목 | 01 첫 방문 | 02 재시작 후 | 03 재시작 후 |
|---|---|---|---|
| `deriveProbes["P-256"]` | ok / created | ok / loaded (keyId 동일) | ok / loaded |
| `deriveProbes["X25519"]` | ok / created | ok / loaded (keyId 동일) | ok / loaded |
| `hpke.rfcVector` (A.3.1, AES-128-GCM) | ok (9개 대조 전부 일치) | ok | ok |
| `hpke.selfRoundtrip` | AES-128·256 true | true | true |
| `hpke.persistedKey` (AES-256-GCM, non-extractable) | ok / created | ok / loaded | ok / loaded |

- 데스크톱 Chrome 157에서 X25519는 생성·IndexedDB 저장·재로드·`deriveBits`·`exportKey` 거부 모두 P-256과 동일하게 동작했다.
- 벡터 검증 범위: AES-128-GCM 스위트(RFC A.3.1)만. **AES-256-GCM 스위트는 RFC 벡터가 없어 벡터 미검증**(자체 왕복만).
- 미검증: 이 실행은 재시작 사이 간격이 수십 초라 7일 미사용·OS 업데이트 후 동작과 Safari·모바일·웹뷰 전부는 미검증이다. `@hpke/core`·hpke-js의 non-extractable decap은 범위 밖(후속 과제).
