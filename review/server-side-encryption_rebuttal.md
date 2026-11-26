# 반박 검토: 서버 측 봉투 암호화 + 기기 접속 통제 (reviewer, 2026-11-27)

- 대상: `plan/impact/2026-11-27_server-side-encryption.md`(초안)
- 기준: `plan/decisions.md` D-002·D-024·D-055, `review/D-057-059_rebuttal.md`
- 대조한 코드: `back/api/src/{auth/key-provider.ts,keys.ts,logging.ts,modules/{sensitive,signing,files,devices,auth}}`, `back/api/test/support.ts`, `back/db/migrations/0002·0003·0005·0007·0008·0012·0023·0024`, `packages/{crypto-core,shared/src/crypto-ports}`, `infra/compose/compose.yml`, `docs/infra/2026-11-26_staging-cicd.md`, `data/legal/*/v0.json`, `front/web/src/features/**`
- 독립 판정. 초안이 스스로 적은 R-1~R-13을 그대로 받지 않고 다시 따졌다. [추정] = 확인 못 한 판단.

## 판정: 조건부 PASS (필수 수정 M1~M8)

방향(K0=A)은 받아들일 수 있다. 초안은 "암호학적 보장 상실·RCE 피해 확대·1인 운영자 통제 불가"를 숨기지 않고 적었다(2.1·2.3). 그러나 **운영자·개발자 단독 열람 경로 중 가장 쉬운 것(배포 파이프라인)과 계정 탈취 경로(이메일 단일 요소)가 빠졌고**, 기기 통제의 실효를 과대평가했으며, 영향 범위 표에 내부 모순(hpke 제거 vs 기기 소지 증명 유지)과 누락이 있다. 아래를 반영하면 결정(D-060) 기록으로 넘어가도 된다.

---

## 1. 운영자 통제(D-002 대체안)

| 경로 | 초안 기재 | 판정 |
|---|---|---|
| DB 덤프·백업 단독 | KEK가 DB 밖 → 불가(분리 조건부) | 맞다. 단 `user_totp.secret_kms_enc`·래핑 DEK도 같은 백업에 있으므로 "백업 + 키 파일/IAM 키"가 함께 새면 끝. 초안 1.6이 정직하게 적음 |
| api 서버 루트 | RCE = 전체 평문(2.3) | 맞다. 추가: 루트는 `/proc/<pid>/mem`·힙 스냅샷으로 **DEK 캐시**를 읽는다. 코어 덤프 끔만으로 부족 |
| KMS 권한 | 운영자 IAM에 Decrypt 없음 | **과장.** Lightsail이면 api용 장기 액세스 키가 서버 파일에 있고 운영자는 서버 루트다. "운영자 IAM에 Decrypt 없음"은 실효 0. 2.2-1을 "통제"가 아니라 "탐지 보조"로 다시 적을 것 |
| 감사 체인 앵커 | 앵커 전 수정 창(R-5) | 부분. 앵커는 **사후 변조**만 드러낸다. 운영자가 audit 호출을 빼고 배포하면 **기록 자체가 생기지 않는다**(완전성 보장 없음). 이 한계를 2.3에 추가 |
| break-glass(`support_access_grant`) | 운영자 평문 열람의 유일한 정상 경로 | 표현 수정. 0002 CHECK·RLS는 앱 경유 지원 인력 통제다. DB 소유자는 행을 직접 넣거나 우회한다. "운영자 통제"가 아니라 "지원 인력 통제" |
| 로그 | redaction 추가 | `logging.ts`는 오류 메시지의 주민번호 모양만 가린다. 평문 입출력이 생기면 zod 검증 오류(값 포함 가능)·DB 오류 `detail`(UNIQUE 위반 값)·`err.cause`가 새 경로다 [추정] |

### 빠진 공격 경로(필수 M1)
1. **배포 파이프라인 = 평문 전체.** `docs/infra/2026-11-26_staging-cicd.md` §요약: "main push 권한이 있으면 스테이징 컨테이너 안에서 코드를 실행할 수 있다". AGENTS §6.1·6.2상 **협업자도 main에 직접 push**한다. D-024에서는 악성 배포가 이후 열람분만 노렸지만, 서버 키 구조에서는 악성 api 코드 1회 배포로 **과거 전 테넌트 평문**을 KMS 권한으로 풀어 반출한다. 사람 승인·흔적도 CI 로그뿐. 운영 배포는 (a) main 자동 배포 금지, osqtr 수동 승인 (b) 운영 KMS 자격은 스테이징·CI와 완전 분리 (c) 협업자 범위의 대외 표기 반영이 필요하다.
2. **RLS·RBAC 결함 = 평문.** 지금은 RLS 버그가 암호문만 흘린다. 앞으로는 sensitive 모듈이 RLS 결과를 그대로 복호화하므로 권한 버그가 곧 평문 유출이다. DEK 선택은 요청 테넌트가 아니라 **봉투 AAD의 tenant_id·dek_id**로 하고, 불일치면 거부(KMS EncryptionContext와 이중)를 done_when에 넣는다.
3. **IAM 키 오프호스트 사용.** 2.3은 "폐기·탐지 가능"이라 했지만 탐지 수단이 없다. KMS 키 정책에 `aws:SourceIp`(Lightsail 고정 IP) 조건, Decrypt 비정상 빈도 CloudWatch 알람을 필수로. DEK 캐시 때문에 대량 반출도 테넌트당 Decrypt 1회라 빈도 탐지가 약하다는 점도 적는다.

## 2. 키 계층

- 테넌트 DEK·색인 키 목적 분리, EncryptionContext: 타당.
- KEK 회전(재래핑만): 타당.
- **스테이징 로컬 마스터키 파일**: `compose.yml` secrets가 `db_url_*`·`totp_key`·`pepper`와 같은 `${BZ_SECRETS_DIR}`에 있다. 같은 디렉터리·같은 호스트·같은 사용자 → "DB 유출자 단독 불가"가 스테이징에서는 성립하지 않는다. 합성 데이터 전용이면 수용 가능하나, (필수 M2) "스테이징에 실데이터 금지"를 런북·D-060에 명시하고, 로컬 파일 KEK는 운영에서 **설정으로 금지**(NODE_ENV=production이면 기동 거부)한다.
- 백업 복구: KMS 키 삭제 대기 30일·권한 분리 동의. R-12 "로컬 비상 사본"은 두지 않는 쪽을 추천(두면 R-2·R-3 무력화). 대신 KMS 다중 리전 복제 키는 [확인필요].
- 권고: 테넌트 DEK 하나로 무작위 96비트 IV AES-GCM을 쓰면 키당 약 2^32회 암호화가 상한이다. 규모상 문제없으나 회전 기준(암호화 횟수)을 남긴다.

## 3. 기기 접속 통제

- 브라우저 지문을 판단 기준으로 쓰지 않는 결정: **동의**(위조 가능).
- **세션 탈취 우회(필수 M3).** `modules/auth/routes.ts`의 refresh는 쿠키 회전만 하고 기기 소지 증명이 없다. 기기 키는 세션 생성 때만 쓰이므로 refresh 쿠키·access 토큰을 빼가면 기기 통제를 건너뛴다. refresh(또는 민감 API) 때 기기 키 서명 챌린지를 요구해야 "등록 기기에서만"이 성립한다.
- **이메일 계정 탈취(필수 M4).** D-002a(이메일로 비밀번호 재설정) + K6-A 대체(이메일로 새 기기 승인) + TOTP 선택(D-002b) → **이메일 하나로 전체 평문 열람**이 가능하다. K7의 "MFA 미등록자는 비밀번호 재확인"도 재설정한 비밀번호라 막지 못한다. D-024에서는 이메일 탈취로 키를 얻지 못했으므로 명백한 후퇴인데 초안에 없다.
- 승인 대기 세션: "민감 API·쓰기 불가"로는 부족하다. 이름·연락처·청구 메타가 평문이므로 **읽기 전체 차단**으로 한다(권고 → 대기 세션은 기기 승인 화면만).
- 서명 키 = XSS 사용 가능(R-6): 맞다. 기기 통제는 공유·다른 브라우저 억제책이지 XSS 방어가 아니다.
- **ECDSA 전환의 모순(필수 M5, 4절과 연결).** 승인·증인·폐기 소지 증명(`devices/enrollment.ts` approverChallenge·revokeChallenge)은 HPKE 봉인 challenge를 기기 개인키로 여는 방식이다. 표는 `hpke.ts` 제거 + `device_revoke` 유지 + "0017 approver proof 패턴 재사용"을 함께 적어 모순이다. 대안: **기존 ECDH P-256 기기 키와 HPKE challenge 증명을 그대로 유지**(이미 반박 PASS)하고 데이터 래핑만 없앤다. 작업량·회귀 위험이 더 작다. ECDSA로 바꾸려면 0003·0012의 `alg` CHECK(hpke 전용) 교체와 증명 재작성을 표에 넣는다.

## 4. 영향 범위 표·작업량

누락·오분류:
- `packages/shared/src/crypto-ports/index.ts`(DeviceRecipient·DataKeyWrapRow·RewrapDekInput·FieldCryptoPort, D-035) — 표에 없음. 공개 export 변경이라 §6.1 공유 파일.
- `back/api/test/support.ts`가 crypto-core `wrapDek`·HPKE 기기 등록 헬퍼를 제공하고, 이를 documents·files·signature-stroke·claim-pdf-documents·idempotency/*·characterize/{sensitive,signing,devices} 등 약 25개 테스트가 쓴다. 표는 device-enroll·key-loss 계열만 적었다. **characterize 테스트는 리팩터 기준선**이므로 REFACTOR_PLAN과 충돌 여부를 따로 정해야 한다.
- `back/db/test/{fixtures-m2.ts,m2-keys.test.ts,m9-device.test.ts,support/schema/app.ts}`.
- `docs/api/devices.md`(D-055·witness 절 대량), OpenAPI 산출물·`front/web/src/platform/api/generated.ts` 재생성.
- `infra/compose/compose.yml`의 `key-shred` 서비스, KMS 자격 secrets 추가.
- `data/legal/*/v0.json` 3종 + 0027 legal_acceptance 재동의(아래 6절).
- `file_object.sha256_cipher`(0005)와 `files/routes.ts:115`의 (data_key_id, sha256_cipher) 중복 판정 — 파일 재암호화 시 함께 깨진다(R-10 답).
- 작업량: 4.5M은 **과소**로 본다 [추정]. AGENTS §8 게이트(debugger·reviewer·web-tester)가 SE-04·05·06·08·09·10에 빠져 있고, 테스트 재작성 범위가 위처럼 넓다. 상쇄 −700K도 근거 없는 추정. **5.5~6.5M**으로 잡고 상쇄는 별도 표기를 권고한다. M5 대안(기기 키 유지)을 쓰면 SE-07이 약 150K 준다.

## 5. 전환 시 남는 위험

- 서명 링크: 고객 평문 제출은 타당. 다만 서버가 평문을 갖게 되면 **링크 화면에 민감 값을 보여 주고 싶은 유혹**이 생긴다. 링크 토큰 + 생년월일(공격자가 알 수 있는 값)만으로 열리므로, 고객 화면에는 지금처럼 민감 값을 보여 주지 않거나 마스킹만 한다는 규칙을 D-060에 둔다(필수 M6). commitment(`claim.commitment_hash`)는 서버 계산으로 바뀌므로 0015 DEFINER 입력 경로도 표에 넣는다.
- 파일 봉투(서버 발급 키, R-13): 노출 수준은 기존과 같다(브라우저가 평문 키를 가졌던 것은 동일). 키는 파일 1개·업로드 1회용, 업로드 완료 전 만료, 다운로드 때마다 감사. 동의.
- 감사 해시 체인: 체인 자체는 값이 없어 충돌 없음. 완전성 한계는 1절.
- 0023 commitment와 재암호화(K11): 0007 내용 잠금 때문에 draft가 아닌 청구의 `values_enc`는 애초에 바꿀 수 없다. K11-C(재암호화 안 함)가 맞고, KEK 회전은 재래핑이라 무관. 파일 `sha256_cipher`도 같은 이유로 C가 안전.

## 6. 법률·대외 표기(K9)

"운영사도 열 수 없다" 계열 문구가 남은 곳(SE-14 범위 `docs/**`보다 넓다, 필수 M7):
- `data/legal/planner_terms/v0.json`(운영사는 민감정보를 열 수 있는 키를…), `privacy_policy/v0.json`(기기에서 암호화된 상태로만 저장), `processing_entrustment/v0.json`(운영사는 이를 열 수 없습니다) → 새 버전 v1 + 0027 재동의 흐름.
- `front/web/src/features/legal/model/index.ts:16`, `features/security/components/SecurityPanel.tsx:179`("서버는 원문을 볼 수 없습니다"), `features/claims/flows.ts:2`, `customers/{api,flows}.ts`·`CustomerForm`·`CustomerDetail`·`RecordPanels`, `claims/components/{ClaimDetail,ClaimForm,ClaimEdit}`, `delivery/components/DeliveryPanel.tsx`, `key-loss/**`, `devices/**`.
- `plan/scope-draft.md`·`plan/tasks.md`·`SPECS.md`, `back/api/src/modules/{claims/routes.ts,sensitive/index.ts,signing/routes.ts}` 주석.
- 처리위탁 문서는 "수탁자가 열 수 없음"을 근거로 했을 수 있어 D-056 R2 국외 이전과 함께 법률 검토가 필요하다.

## 필수 수정 요약
- M1 배포 파이프라인·협업자 push·RLS 결함·IAM 키 오프호스트 경로를 2.3에 추가하고 운영 배포 수동 승인·SourceIp 조건·AAD 기반 DEK 선택을 통제로 넣는다.
- M2 스테이징 실데이터 금지, 운영에서 로컬 파일 KEK 기동 거부.
- M3 refresh(또는 민감 API) 기기 소지 증명.
- M4 이메일 단일 요소 차단(K6·K7 수정, 아래).
- M5 기기 키 방식 모순 해소(기존 ECDH+HPKE 증명 유지 추천).
- M6 서명 링크 화면 민감 값 비노출 규칙.
- M7 K9 위치 목록·법률 문서 버전업·재동의.
- M8 영향 표 누락(shared crypto-ports, test support, db test, docs/api, compose, sha256_cipher) 보충, 작업량 재추정.

## K0~K11 의견

| # | 추천 | 의견 |
|---|---|---|
| K0 | A | **조건부 동의**. M1~M8 반영과 법률 검토(R-9) 전제. 하이브리드(주민번호만 D-024) 기각 판단도 동의 — 기기 래핑 인프라가 그대로 남아 이득이 작다 |
| K1 | A | 동의 + 조건: `aws:SourceIp` 조건, 키 관리 주체 분리, 운영 로컬 파일 금지, EC2 이전(인스턴스 역할)을 운영 개시 조건 후보로 사용자에게 올림 |
| K2 | A | 동의 |
| K3 | A | 동의. F4 오라클은 DB 쿼터로 |
| K4 | 3 | 동의 |
| K5 | B | 동의. 다만 공유 억제 효과는 M3 없이는 거의 없다 |
| K6 | A | **수정 동의(A')**: 이메일 대체 승인은 (1) TOTP 등록자는 TOTP 필수 (2) 최근 N일 내 비밀번호 재설정 시 불가 (3) 24시간 대기 + 기존 기기·메일 알림·취소 가능 (4) owner·admin은 이메일 대체 불가(다른 owner·admin 승인 또는 지원 절차) |
| K7 | A | **강화**: 전체값 열람·반출·PDF는 **TOTP 필수**(비밀번호 재확인 대체 불가). D-002b(MFA 권장)와 충돌하므로 사용자 결정으로 올린다 |
| K8 | A | 동의 |
| K9 | 필수 | 동의, M7 범위로 확대 |
| K10 | A | 동의 |
| K11 | C | 동의. 0007 내용 잠금으로 재암호화 대상이 draft뿐이라 충돌 실익이 없다. 파일 sha256_cipher도 C로 정리 |
