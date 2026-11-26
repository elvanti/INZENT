# SE-02 반박 검토: D-060 · D-061 · D-057~059 서버판 · schema §11 · tasks SE (reviewer, 2026-11-27)

- 대상: `plan/decisions.md` D-057~D-061(서버판 블록), `plan/schema.md` §11, `plan/tasks.md` SE-01~24
- 대조한 코드: `back/api/src/modules/{auth/routes.ts,devices/routes.ts}`, `back/db/migrations/0001~0028`(객체 정의 grep), `.github/workflows/`, `gh repo view`(저장소 **PRIVATE**, 소유자 개인 계정 OSQTR, 플랜 조회 불가)
- 독립 판정. 이전 반박(M1~M8)과 SE-01 "반영 완료" 표기에 동조하지 않고 다시 대조했다. [추정] = 확인 못 한 판단.

## 판정 요약

| 대상 | 판정 | 핵심 사유 |
|---|---|---|
| D-060 | **조건부 PASS** | M1·M2·M5~M7 반영 확인. K12는 osqtr 본인을 묶지 못한다는 점을 적었으나 구현 수단(N-SE1 A)이 플랜에 따라 불가할 수 있음(S2). 기기 바인딩 소지 증명 누락(B1)이 ⑤의 "등록 기기에서만"을 깨뜨림 |
| D-061 | **FAIL** (B1·B2 수정 시 조건부 PASS) | B1: 세션-기기 바인딩이 소지 증명 없이 기기 id만으로 된다(현행 `/devices/:id/use`) — 새 기기 승인 전체 우회. B2: 관리자 TOTP 초기화 + 이메일 = 계정 탈취 경로 잔존 |
| D-057 서버판 | **조건부 PASS** | F1·F3 해소, F2 해소, F4 남음(수용), F5 해소. 회전 중 UNIQUE 공백(S4), 2B 법률 게이트가 SE-22 done_when에 없음(S5) |
| D-058 서버판 | PASS | 필수 수정 1~5 반영. 경미 1건 |
| D-059 서버판 | PASS | |
| schema §11 | **조건부 PASS** | 제거 목록 누락·오기(S6), `auth_refresh_rotate` 출처 오기 |
| tasks SE | **조건부 PASS** | 게이트·done_when 대체로 충실. B1·B2·S3·S4·S5 done_when 추가 필요. 작업량 재편 제안(§7) |

---

## 1. M1~M8 반영 대조

| # | 요구 | 반영 위치 | 판정 |
|---|---|---|---|
| M1-1 배포 파이프라인 | 운영 자동 배포 금지·승인·자격 분리 | D-060 ④·⑥ K12, SE-22 | **부분**. 설계는 반영. 강제 수단은 N-SE1 미결이고 비공개 저장소 플랜 제약 때문에 A안 실현성 [확인필요](§3) |
| M1-2 RLS 결함 | AAD 기반 DEK 선택 | D-060 ②, SE-03 done_when | 반영 |
| M1-3 IAM 키 오프호스트 | SourceIp·빈도 알람·캐시로 탐지 약함 명시 | D-060 ②·④, SE-22 | 반영 |
| M1(감사 완전성) | audit 빠진 배포 = 기록 없음 | D-060 ④·⑩ | 반영 |
| M2 | 스테이징 실데이터 금지, 운영 로컬 KEK 기동 거부 | D-060 ②·⑥·⑧, SE-03·SE-21 | 반영 |
| M3 | refresh 소지 증명 | D-060 ⑥, SE-07 | **부분**. refresh는 설계됨. 그러나 **세션 최초 기기 바인딩**에 증명이 없다(B1) → M3의 목적이 달성 안 됨 |
| M4 | 이메일 단일 요소 차단 | D-061 ③·④·⑥ | **부분**. TOTP 필수·24시간·조직 owner/admin 금지로 주 경로는 막힘. 관리자 초기화 경유 경로 잔존(B2) |
| M5 | ECDH 기기 키·HPKE challenge 유지 | D-060 ⑤, §11-3 유지 목록 | 반영 |
| M6 | 서명 링크 민감 값 비노출 | D-060 ③, SE-10 | 반영 |
| M7 | 문구 위치·법률 문서 v1·재동의 | D-060 ⑨, SE-17·SE-18 | 반영 |
| M8 | 영향 표 누락 보충·재추정 | SE-19(test support 25개), SE-20(crypto-ports), SE-18(docs/api), SE-21(compose), §11-1(sha256_cipher) | 반영. 작업량은 §7 |

## 2. 차단(Blocker)

### B1. 세션-기기 바인딩에 소지 증명이 없다 (D-061 ⑤⑥, schema §11-2, SE-07·08)
- 현행 `back/api/src/modules/devices/routes.ts:139` `POST /devices/:id/use` → `app.auth_session_bind_device(sid, id)`(0012:42). 검사는 "그 사용자의 active 기기인가"뿐, **기기 키 소지 증명 없음**. D-024에서는 키 없이 바인딩해도 복호화를 못 하니 무해했지만, D-060에서는 바인딩 = 평문 열람 권한이다.
- §11-3은 `auth_session_bind_device`를 "유지"로 두고, §11-2 `auth_session_admit(p_user, p_device, …)`도 p_device 증명 요건이 없다. SE-07·08 done_when에도 없다.
- 공격: 실시간 피싱 프록시로 비밀번호+TOTP 1회 탈취 → 새 브라우저에서 피해자의 기존 기기 id로 바인딩(기기 id는 `GET /devices` 응답·알림·감사 meta에 노출) → **승인 대기 없이 active 세션**. refresh는 challenge를 못 열어 14분 뒤 끝나지만, 로그인 직후 `mfa_at`이 신선하므로 그 14분 동안 전체값 열람·반출(K7)까지 가능. K6(새 기기 승인)·K4(3대)·⑤(승인 대기 읽기 차단)가 전부 우회된다.
- 수정: 세션을 active 기기에 묶는 **모든 경로**(admit·bind·기기 승인 직후 전환)는 HPKE challenge 소지 증명(0017 approver proof 패턴)을 같은 트랜잭션에서 요구. 증명 전 세션은 `pending_device`. `/devices/:id/use`는 증명 필수로 교체하거나 삭제. done_when: "다른 브라우저에서 기존 기기 id로 바인딩 시도 → pending 유지·403·감사".

### B2. 관리자 TOTP 초기화 + 이메일 = 계정 탈취 (D-061 ④⑥)
- 경로: 공격자가 피해자 이메일 장악 → (a) 피해자를 사칭해 admin에게 "폰 분실" 초기화 요청(정상 업무 흐름이라 사회공학 난도 낮음) → (b) 이메일로 비밀번호 재설정 → (c) 로그인 = 등록 모드, "재등록 전 이메일 확인"도 공격자 메일함이 통과 → 공격자 TOTP 등록 → (d) 새 기기 pending → 24시간 뒤 이메일 승인(링크 + **공격자 자신의 TOTP**) → active. planner는 조직 owner/admin이 아니어서 이메일 승인이 허용된다. 알림은 "기존 기기·메일"인데 메일은 공격자 손이고 기존 기기 알림은 앱을 열어야 보인다.
- 24시간 차단은 대기일 뿐 요소가 아니다. 이 경로에서 실제 요소는 "이메일" 하나다(admin 초기화는 공격자가 유도 가능).
- 수정(택1, 추천 ①): ① TOTP 초기화(관리자·복구 재등록 포함) 뒤 **첫 새 기기는 이메일 승인 불가** — 기존 기기 승인 또는 **초기화한 admin의 승인**(admin이 대면·전화로 본인 확인)만. ② 초기화 뒤 7일간 이메일 승인 불가 + 초기화한 admin에게도 승인 요청 알림·거부권. 추가: `totp_recovery_reenroll`도 `email_approval_blocked_until`을 설정(현재 비밀번호 재설정·관리자 초기화만 설정 — 비밀번호+복구 코드 소지자가 즉시 이메일 승인 가능).
- 개인 테넌트(N-SE6 추천 적용 시): 개인 owner는 admin 초기화가 없으므로 경로는 "비밀번호 + 복구 코드 또는 TOTP 탈취"로 좁다 — 수용 가능.

## 3. 중대(Serious)

### S1. CSRF·쿠키 (D-061 ①②)
- 같은 출처 프록시(D-043): SameSite=Strict + 비안전 메서드 Origin 허용 목록은 **성립**. 브라우저 fetch는 같은 출처 POST에도 Origin을 보낸다. 메일 링크로 진입한 첫 탐색 요청에는 Strict 쿠키가 안 가지만 SPA 정적 셸이라 이후 같은 사이트 fetch에는 실린다 — 문제 없음(이메일 승인 페이지는 토큰+TOTP로 인증하므로 쿠키 불필요, 설계 일치).
- 보완 필요: (a) Origin 훅의 **예외 목록**을 명시(서명·동의 고객 링크는 같은 출처라 그대로 검사, 향후 팩스·웹훅 콜백처럼 Origin 없는 서버 간 호출은 쿠키 인증을 받지 않는 별도 경로로만). (b) `Sec-Fetch-Site: same-origin` 검사를 보조로 추가 권고(Origin 누락 구형 클라이언트 진단용).
- **Tauri 원격 URL**: 결정 문서·SPECS·ARCHITECTURE에 Tauri 언급이 없다([확인필요], 디스패치에만 등장). 원격 URL(webview가 `https://운영도메인`을 직접 로드)이면 쿠키·Origin이 1자 출처라 **성립**한다. 로컬 번들(`tauri://localhost`, `http://tauri.localhost`)이면 api가 다른 사이트가 되어 Strict 쿠키가 가지 않고 Origin 검사도 실패 → **성립 안 함**. 원격 URL 채택 시 조건: IPC 노출 범위를 운영 출처로 한정(capabilities `remote.urls`), WKWebView·WebView2의 쿠키 저장소 지속성 확인. 결정이 필요하면 D-061 ①의 "같은 출처 전제" 문장에 "데스크톱 앱은 원격 URL 방식만"을 추가.

### S3. refresh 회전 + 소지 증명의 동시성 (D-060 ⑥, D-061 ①)
- 현행 0010 `auth_refresh_rotate`는 10초 유예(`superseded`, 409)가 있어 탭 경쟁 시 세션을 죽이지 않는다 — 유지할 것(D-061에 명시 없음).
- 새 문제: challenge가 **회전 승자 탭의 응답 본문**으로만 온다. 밀린 탭은 새 쿠키는 공유받지만(같은 쿠키 저장소) 새 sealed challenge가 없다 → 재시도 시 증명 실패 → 설계상 **세션 폐기(pop_failed)** → 다중 탭 사용자 강제 로그아웃. 새로고침·탭 종료로 challenge를 잃어도 같다.
- 수정: (a) 클라이언트 refresh 단일 비행 — `navigator.locks.request('bz-refresh')` + 결과(sealed challenge)를 IndexedDB 또는 BroadcastChannel로 공유 (b) 서버: access가 유효한 동안 `GET /auth/session`이 현재 sealed challenge를 다시 내준다(봉인돼 있어 재노출 무해) (c) 증명 **불일치**만 세션 폐기, 증명 **누락**은 401(폐기 안 함) — 누락 폐기는 공격자가 피해자 세션을 끊는 DoS 수단도 된다. done_when: "두 탭 동시 refresh → 둘 다 유지", "새로고침 후 refresh 성공".
- 한계 기록: non-extractable 키도 Chrome은 프로필 IndexedDB에 그대로 저장한다. 프로필 통째 복사(인포스틸러)는 쿠키와 기기 키를 함께 가져간다 — refresh 증명은 "쿠키만 탈취"를 막는다. D-060 ⑤ 한계에 추가.

### S2. K12 실현 수단 (D-060 ⑥ N-SE1)
- 확인: 저장소는 **비공개·개인 계정 소유**. Environment required reviewers는 비공개 저장소에서 Enterprise 전용 — D-060 기재와 일치.
- A안(`release` 브랜치 보호 + 운영 Environment는 `release`만): 비공개 저장소의 브랜치 보호·Environment·배포 브랜치 정책은 **Pro 이상** [확인필요: OSQTR 계정 플랜. Free면 A안 자체가 불가]. 개인 계정 저장소는 "push 제한(누가 push 가능)" 규칙이 없고 협업자는 전원 write다. 구성: required approvals 1 + "최근 push 승인 필요" + 오래된 승인 무효화 + 관리자 포함 + force push·삭제 금지 + Environment 배포 브랜치 = `release`만 + 운영 비밀은 Environment에만. 이러면 협업자·osqtr 단독 GitHub 경로는 막힌다. **osqtr는 관리자라 설정을 끌 수 있고**, 개인 계정 저장소는 설정 변경 감사 로그가 약하다.
- 대안 평가:
  - B(Enterprise): 강제력 A와 동급(관리자 우회 가능은 같음), 비용만 듦. 비추천.
  - C(공개 전환): 코드 공개. 비추천.
  - D(2인 서명 태그 + 운영 서버 pull): 서버 배포 스크립트가 `git verify-tag`(ssh allowed_signers에 osqtr·승인자 키)로 **두 서명**을 확인한 커밋만 배포. GitHub 계정 탈취·GitHub 설정 우회에 강하다(승인자 서명 키는 GitHub에 없음). 단 osqtr가 서버 루트라 스크립트를 고칠 수 있다 — 서버 측 수단은 전부 같은 한계.
  - E(**KMS 키 정책 관리자 = 승인자**): KMS 키 정책 변경 권한을 승인자 IAM(또는 루트 MFA를 승인자 보관)에만 둔다. osqtr는 SourceIp 조건 해제·자기 Decrypt 부여·키 삭제 예약을 혼자 못 한다. 런타임 루트 열람은 못 막지만 **유일하게 osqtr 본인을 묶는 기술 통제**다. CloudTrail 알림을 승인자 메일로.
- 추천: **A + E**(무료, SE-22 범위). D는 운영 1차 점검 후 후속. 플랜이 Free면 A 대신 D를 즉시. D-060 ⑥ 한계 문장에 "K12는 협업자·계정 탈취·실수를 막고, osqtr 본인은 E로 키 정책만 묶는다"로 정정 권고.

### S4. D-057 회전 중 중복 공백 (D-057 ④⑨, §11-4)
- UNIQUE `customer_rrn_bidx_owner`는 `rrn_bidx_key_id`를 포함한다. 회전 중 옛 버전 행과 새 버전 행은 같은 주민번호라도 bidx가 달라 **UNIQUE가 잡지 못한다**. `customer_rrn_set`이 살아 있는 전 버전으로 계산해 확인하더라도 확인-삽입 사이 경합이 있다.
- 수정: `customer_rrn_set`이 (tenant, owner) 단위 advisory lock 아래에서 전 버전 확인 후 삽입, 또는 회전 잡이 버전 전환 동안 해당 테넌트 set을 잠금. SE-11 done_when에 "회전 중 같은 담당자 중복 삽입 거부" 추가.
- HMAC 키 보관: KMS 래핑(L1', purpose index)·DEK와 목적 분리·캐시 — 타당. 회전 **기준**(유출 의심·주기)이 없다 → 런북 항목으로.

### S5. 2B 법률 게이트 연결 (D-057 ⑥)
- D-057 ⑥은 "SE-22에 운영 게이트"라고 쓰지만 **SE-22 done_when에 법률 확인이 없다**. 법률 조건은 SE-18 done_when("사용자 완료 표시 전까지 운영 오픈 불가")에만 일반 문구로 있다. 제24조의2(주민번호 처리 근거)·처리위탁·R2 국외 이전·안전성 확보조치가 개별 체크 항목으로 없다.
- 수정: "운영 오픈 게이트" 체크리스트를 SE-22 done_when에 둔다 — ① 법률 확인 4항목 사용자 완료 표시 ② SE-11 색인 키 회전 잡 완료(⑨) ③ v1 약관 재동의 ④ K12·E 설정 확인 ⑤ N-SE3 결정. 운영에서 `customer_rrn_storage` 플래그를 켜는 것은 ①이 완료된 뒤에만(플래그 기본값 off, 켤 때 감사).

### S6. 마이그레이션 대조 (schema §11, back/db/migrations)
- 순서 0029(SE-04)→0030(SE-05)→0031(UX-42)→0032(SE-11)→0033(UX-44)→0034(SE-20): 의존 맞음(0032가 0031 `customer_consent_valid`·철회 트리거를 확장, 0033이 0029 `assert_dek_tenant` 사용). 현재 마지막 0028 — 번호 충돌 없음.
- 제거 목록 객체는 실재 확인(0003·0012·0015·0017·0018·0025·0026·0028). **누락·오기**:
  - 누락: `app.device_enrollment` 표·`device_enrollment_closed`·`device_enrollment_transition`·`device_enrollment_one_open`(0003·0017), `device_enroll_verify_code`(0017), `key_loss_cancel_by_token`·`key_loss_cancel_for`(0017·0018), `device_key_transition`·`data_key_generation_check`·`data_key_gen` 트리거(0003), `reentry_open`·`reentry_one_open` 인덱스, **0018 `internal_key_shred*` RLS 정책 9개(bz_owner `USING (true)` UPDATE — customer·claim_party·bank_account·file_object 등)**, `file_unpurged_dek` 인덱스(0018), `file_slot_live`(0028, 재사용 여부 판단), 0018판 `signature_immutable`의 파기 예외 분기, `device_key.revoke_reason`의 `generation_shred`(0003).
  - 오기: `key_shred_purged`는 없음 → 실제 `key_shred_object_purged`(+`key_shred_batch/begin/due/finish`). D-061 "0002·0003 `auth_refresh_rotate`" → 실제 정의는 **0010**(`auth_session_create`·`auth_login_lookup`·`totp_accept`도 0010).
  - 0029 `ref.kms_key_version.purpose`: 0001은 CHECK가 아니라 `kms_one_active (purpose) WHERE active` 부분 UNIQUE — 테넌트 DEK는 KEK 버전 행이 아니라 `data_key` 행이므로 purpose 추가가 필요한지 재검토([확인필요] 표기는 적절).
- SE-20 done_when("§11-3 객체 pg_catalog 0개")은 목록이 불완전하면 통과해도 잔존 → 목록 보충 후 "0003·0017·0018·0025·0026·0028에서 만든 객체 중 유지 목록 외 0개"로 역방향 검사 권고.

## 4. D-057 F1~F5 재판정

| F | 판정 | 근거 |
|---|---|---|
| F1 운영자 키 수령 경로 | 해소(목적 소멸) | 키 배포 없음. 운영자는 원래 풀 수 있음(D-060 ⑦에 정직하게 기록) |
| F2 오라클 열 권한 | 해소 | bz_app SELECT·INSERT·UPDATE 없음, DEFINER 2개, 일괄도 등록과 묶음 |
| F3 pepper | 해소 | 키가 KMS 밖 DB에 없음. 단 "DB 덤프 + api 루트" 동시 유출은 여전히 역산(D-060 ④와 같은 한계) |
| F4 내부자 오라클 | 남음(수용) | 쿼터·집계 감사·80% 알림. assistant 저속 추측은 탐지만 |
| F5 회전 | 해소(S4 조건) | 서버 잡으로 단순화, 운영 전 필수. 회전 중 UNIQUE 공백은 S4 |

## 5. 경미

- D-058: `consent_request.channel='in_person'`은 `token_hash` NULL 허용 — 생년월일 2차 확인·시도 제한 열도 NULL 허용 CHECK를 같이 정의할 것.
- D-061 ⑤ "사용자당 2개 세션" vs ⑥ "기기 3대": 의도대로면 문제없으나 화면 문구에서 혼동 — SE-16에 안내 문구.
- D-061 ③ 기존 TOTP 미등록 사용자: 배포 후 첫 로그인이 비밀번호만으로 등록 모드에 들어간다(이메일+비밀번호 재설정으로 선점 가능). 스테이징 초기화(SE-21)로 실사용자는 없으나, `totp_reenroll_requires_email`의 기본값을 "미등록 기존 사용자 = true"로 백필하는 한 줄을 0030에 권고.
- N-SE4(절대 상한): 유휴 1일 회전만이면 영구 세션 — 7일 상한 추천에 동의. refresh 증명이 있어도 기기 자체 탈취(잠금 해제된 노트북)에는 상한이 유일한 제한.

## 6. 사용자 결정 필요(추천 포함)

| # | 질문 | 추천 |
|---|---|---|
| N-SE1 | K12 강제 방식 | **A(release 보호) + E(KMS 키 정책 관리자 = 승인자)**. 먼저 OSQTR 계정이 Pro인지 확인 — Free면 A 불가, D(2인 서명 태그 + 서버 pull)로 |
| B2 | TOTP 초기화 뒤 새 기기 승인 | 초기화 뒤 첫 새 기기는 이메일 승인 불가, 기존 기기 또는 초기화한 admin 승인만 |
| N-SE4 | 절대 상한 | 7일 |
| N-SE6 | 이메일 승인 금지 범위 | 조직 owner·admin만(아키텍트 추천에 동의) |
| Tauri | 데스크톱 방식 | 쿠키 설계를 유지하려면 원격 URL 방식만 허용 |

## 7. 작업량(9.6M) 평가와 축소안

- 9.6M은 게이트·테스트 이전 범위를 반영해 **과소는 아니다**. 오히려 확장→전환→제거 이중 작업이 부풀린 부분이 있다 [추정].
- 근거: 운영 데이터 0·스테이징 초기화(D-060 ⑧)·Q-SE3(스테이징 일시 깨짐 허용)인데도 0029 `assert_dek_tenant` 옛 분기, 전환기 기존 테스트 전부 통과, SE-19의 25개 테스트 이전, SE-20 제거를 따로 둔다. 폐지 기능(key-loss·witness·enroll 재래핑·D-055)의 코드·테스트를 **전환 동안 살려 두고 고치는 비용**이 든다.
- 축소안:
  1. **폐지 기능 선삭제**(SE-20의 key-loss·witness·enroll rewrap 부분을 SE-03 전으로): 이후 TASK가 깨뜨릴 테스트가 줄고 SE-19 이전 대상이 감소. 절약 약 0.6~0.9M [추정]. 단 CI 초록 유지를 위해 front 해당 화면도 같은 커밋에서 숨김.
  2. **MVP 축소(운영 오픈 뒤로)**: 이메일 기기 승인(K6 대체 경로, B2 수정 포함) → 처음엔 "기존 기기 승인 + 지원 절차"만; SE-14 외부 앵커 → 운영 1차 점검 후(감사 체인은 이미 있음); K5 동시 세션 정책 → "기기당 1세션"만. 절약 약 0.6~0.8M [추정]. 위험: 기기 전부 분실 시 지원 부담 — 사용자 수가 적은 초기에는 수용 가능.
  3. SE-05를 SE-07에 합치기(같은 맥락, 읽기 비용 중복): 약 0.1M.
- 합계 약 1.3~1.8M 절감 → **약 7.8~8.3M** [추정]. 단계화: 1단계(스테이징 전환) SE-03·04·06·07·08(기존 기기 승인만)·09·10·15·17·19·21 → 2단계(운영 오픈 게이트) SE-11·12·13·18·22 → 3단계(오픈 후) 이메일 승인·SE-14·SE-24.

## 8. 필수 수정 목록(SE-01 재작업용)

- B1 세션-기기 바인딩 소지 증명(D-061 ⑤⑥·§11-2·§11-3 유지 목록·SE-07/08 done_when)
- B2 TOTP 초기화·복구 재등록 뒤 이메일 승인 차단 규칙(D-061 ④⑥·§11-2 함수·SE-08 done_when)
- S3 refresh 단일 비행·challenge 재조회·누락 vs 불일치 구분, 10초 유예 유지 명시
- S5 운영 오픈 게이트 체크리스트를 SE-22 done_when에
- S6 §11-3 누락 객체(특히 0018 `internal_key_shred*` 정책)·오기 정정
- S4 회전 중 중복 잠금(SE-11 done_when)
- S1·S2는 문서 정정 + 사용자 결정(N-SE1·Tauri)

---

## 재검토 (2026-11-27, architect 개정분 대조)

대조: `plan/decisions.md` 변경 이력 38행·D-057 ⑥⑨·D-060 ⑤⑥⑪·D-061 ①②④⑥, `plan/schema.md` v1.3 §11-0·§11-2·§11-3, `plan/tasks.md` SE v2(453~500행, done_when 추가분). 1차와 같은 기준으로 독립 판정.

### 지적별 반영

| # | 판정 | 근거 |
|---|---|---|
| B1 | **해소** | `auth_session_admit`이 항상 `pending_device`로 만들고, `auth_session_bind_proven`(challenge·nonce 해시·미사용·미만료)만 active로 전환. 0012 `auth_session_bind_device` EXECUTE 회수(0031)·§11-3 정정. SE-07 ①②③·SE-08a done_when에 우회 시나리오 고정. 프로필 복사 한계 D-060 ⑤에 기록 |
| B2 | **해소** | 이메일을 요소에서 제외, 재등록 = 기존 기기 증명 또는 관리자 일회성 코드(대면·통화, `verified_method`, 30분, 1회, 발급자 ≠ 대상). `email_approval_locked`가 관리자 초기화·복구 재등록 모두에 걸림. SE-07 ⑤·SE-08b done_when 반영. 잔여: 대상 비밀번호를 아는 악의적 admin은 초기화+코드 자기 발급으로 탈취 가능 — 감사·본인 알림으로 탐지만(경미, 수용 가능하나 D-061 ④에 한 줄 기록 권고) |
| S1 | 해소 | Origin 예외 원칙(쿠키 인증 경로 예외 없음, 서버 간 호출은 별도 서명 경로), `Sec-Fetch-Site` 보조, Tauri 원격 URL만 + `remote.urls`·`dragDropEnabled:false` |
| S2 | 해소(결정 대기) | Free 확인 사실 반영, 대안 (가)(나)(다) + KMS 키 정책 관리 주체 = 승인자 보조 통제를 공통 조건으로. 사용자 결정 N-SE1만 남음 |
| S3 | 해소 | 0010 유예 유지, 누락 401·불일치 폐기, `/auth/session` challenge 재조회, Web Locks 단일 비행. SE-07 ⑥~⑧·SE-15 done_when. `auth_session_current_challenge`의 보관 방식은 착수 시 결정 — 무해(봉인본) |
| S4 | 해소 | (tenant, owner) advisory lock + 전 버전 확인, SE-11 done_when 동시 삽입 2건 → 1건 |
| S5 | 해소 | SE-22 오픈 게이트 체크리스트 5항목, 운영 플래그 기본 off·켤 때 감사 |
| S6 | 해소 | 누락 객체·오기 정정, 1차(0029)/2차(0035) 구분, 역방향 검사. 0025판 함수 0017판 복원 조건도 SE-00 done_when에 있음 |
| 경미(in_person CHECK·미등록 기존 사용자) | 해소 | §11-4 CHECK, D-061 ④ 배포 당시 미등록 사용자 처리 |
| 작업량 | 타당 | 8.4M(단계 1 6.4M + 단계 2 2.0M), 후속 0.7M 별도. 옛 분기 제거로 전환기 호환 비용 삭제 — 1차 축소안 취지 반영 |

### architect 확인 요청 2건에 대한 의견

1. **SE-14를 오픈 후로 미룬 것 — 부분 반대(분리 권고).**
   - SE-14에는 탐지 기능(외부 앵커·owner 열람 기록)과 **접근 통제**(grant 없는 지원 세션의 sensitive 호출 거부)가 섞여 있다. 통제 쪽은 오픈 전에 있어야 한다. 오픈 시점에 지원·운영자 세션 경로가 하나도 없음을 확인할 수 있으면 함께 미뤄도 된다(그 경우 "지원 세션 경로 0"을 SE-22 게이트 항목으로 추가).
   - 외부 앵커: D-060 ④는 "감사 기록 조작 → 외부 앵커로 사후 변조 탐지"를 통제로 적었고, ⑨ 대외 문구는 "접근 기록"을 내세운다. 1인 운영자가 DB 소유자이므로 앵커가 없으면 감사 체인은 운영자 앞에서 증거력이 없다. 최소판(일 1회 체인 머리 해시를 운영 서버와 다른 계정의 메일 — 사용자 할 일 ⑥ 주소 재사용 — 로 발송, 약 50~80K [추정])을 단계 2(오픈 게이트)에 두고, R2 Object Lock·owner 열람 기록 화면만 후속으로 미루는 것을 추천한다. 미루려면 D-060 ④ 해당 행을 "오픈 후 적용"으로 고쳐 문서와 일정이 어긋나지 않게 할 것.
2. **HPKE 데이터 래핑 제거를 SE-20(단계 2)에 둔 것 — 동의(조건 1개).**
   - SE-04부터 `assert_dek_tenant`가 기기 래핑 DEK 쓰기를 거부하고(옛 분기 없음), SE-15가 front keystore에서 래핑 경로를 걷어 내므로 단계 1 동안 남는 `wrapDek`·`unwrapDek`·`rewrapDek`은 죽은 코드다. 운영 데이터가 없어 위험이 낮고, crypto-ports 공유 export 변경을 한 번에 묶는 편이 충돌이 적다.
   - 조건: SE-04~SE-19 사이 새 코드가 이 함수들을 다시 쓰지 않도록 **SE-06의 lint 규칙에 `wrapDek`·`unwrapDek`·`rewrapDek` import 금지(기존 파일 허용 목록만)** 를 함께 넣는다. SE-20은 오픈 게이트 전 필수임을 SE-22 체크리스트에 한 줄 추가(현재 단계 2 묶음에는 있으나 게이트 항목에는 없음).

### 재판정

| 대상 | 판정 |
|---|---|
| D-060 | **PASS** (N-SE1·N-SE2 사용자 결정은 SE-22 착수 조건으로 남음) |
| D-061 | **PASS** (경미: 악의적 admin 잔여 위험 기록) |
| D-057 서버판 | **PASS** |
| D-058·D-059 서버판 | PASS(유지) |
| schema §11 v1.3 | **PASS** |
| tasks SE v2 | **조건부 PASS** — ① SE-14 분리(지원 grant 통제·최소 앵커를 단계 2로, 또는 "지원 세션 경로 0"을 게이트에) ② SE-06 lint에 DEK 래핑 함수 import 금지 ③ SE-22 게이트에 SE-20 완료 항목. 셋 다 문서 한두 줄 수정이며 SE-00·SE-03 착수를 막지 않는다 |
