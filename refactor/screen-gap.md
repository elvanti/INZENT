# 필요한 화면 조사 (screen gap)

- 작성: tester, 2026-11-21. 읽기 전용 조사이며 코드는 바꾸지 않았다.
- 경로는 R10 이후 기준이다(front/web, back/api). `refactor/inventory-front.md`의 `apps/web` 표기는 `front/web`으로 다시 확인했다.
- **추정**은 문서·코드를 읽고 추론한 것이다. 규모는 화면 하나 기준이다. S는 하루 안쪽, M은 2~4일, L은 5일 이상(API 신설 포함)이며 모두 추정이다.
- 우선순위: **P0** 오픈 차단(없으면 서비스 흐름이 끊김), **P1** 오픈 직후, **P2** 나중.
- 오픈 정의: D-037(J2, `plan/decisions.md:357-361`). 오픈 E2E 흐름은 R54 "가입 → TOTP → 고객(민감) → 청구(보험사 지정) → 첨부 → 대면·비대면 서명"(`REFACTOR_PLAN.md:549`)이다. **R54는 서명에서 끝나고 문서 생성·전달을 포함하지 않는다.** 아래 P0 판정은 이 공백을 오픈 차단으로 본 것이다(2-1 참고).

## 1. 현재 화면 (front/web/src/app/routes.tsx:82-105)

| 라우트 | 페이지 | 주요 기능 | 연결 API(`/v1` 아래) |
|---|---|---|---|
| `/sign` (공개) | SignPage | 고객 비대면 서명: 열기 → 생년월일 확인 → 서명·제출 | POST `/public/sign/{open,verify,keys,submit}` |
| `/login` | LoginPage | 로그인, TOTP 또는 복구 코드 입력(`LoginPage.tsx:49-80`) | POST `/auth/login`, `/auth/login/mfa` |
| `/signup` | SignupPage | 개인 가입 후 자동 로그인 | POST `/auth/signup`, `/auth/login` |
| `/forgot-password`, `/reset-password` | ForgotPasswordPage, ResetPasswordPage | 이메일 재설정 | POST `/auth/password-reset/{request,confirm}` |
| `/invite` | InvitePage | 초대 수락 | POST `/auth/invitations/accept` |
| `/select-tenant` | SelectTenantPage | 조직 선택 | GET `/me`, POST `/me/active-tenant` |
| `/` | HomePage | 메뉴(역할별) | 없음 |
| `/customers`, `/new`, `/:id`, `/:id/edit` | Customers·CustomerForm·CustomerDetail | 고객 CRUD, 민감 필드 암복호화, 증권·관계·동의 | `/customers*`, `/customers/:id/{sensitive,policies,relations,consents}`, `/policies/:id`, `/consents/:id/revoke`, `/consent-documents`, `/recipient-keys` |
| `/claims`, `/new`, `/:id`, `/:id/edit` | Claims·ClaimEdit·ClaimDetail | 청구 작성, 대상 보험사, 상태 전이(취소), 첨부 업로드, 대면 서명, 비대면 링크 발송·회수 | `/claims*`, `/claims/:id/{targets,status,attachments*,signatures,signing-links}`, `/signing-links/:id/revoke`, `/files`, `/files/:id/content`, `/insurers` |
| `/coverage` | CoveragePage | 보장 분석(브라우저 계산만) | 없음 |
| `/security` | SecurityPage | TOTP 등록, 이 기기 첫 키 등록 | `/auth/totp/*`, GET `/devices`, POST `/devices/first`, `/devices/:id/use`, `/me/key-setup-ack` |
| `/organization` | OrganizationPage | 구성원 역할, 초대, 보조자 배정 | `/tenant/members*`, `/tenant/invitations`, `/tenant/assistant-assignments*` |
| `*` (로그인 후) | NotFoundPage | 404 | 없음 |
| 공통 | AppLayout, StepUp | 로그아웃, TOTP 재인증 | `/auth/logout`, `/auth/totp/verify`, `/auth/refresh` |

### 1-1. API는 있는데 화면에서 호출하지 않는 것 (front/web/src 전체 grep)

| API | 위치 | 의미 |
|---|---|---|
| POST `/claims/:id/documents` | `back/api/src/modules/sensitive/index.ts:347` | 청구 문서 등록(암호화 PDF) |
| POST `/claims/:id/document-ready` | `sensitive/index.ts:458` | signed → document_ready 전이 |
| GET `/files/:id/key` | `sensitive/index.ts:249` | 첨부·문서 복호화 키(열람) |
| GET `/claims/:id/signatures/:signatureId/stroke` | `sensitive/index.ts:288` | 서명 획 열람 |
| POST `/claims/:id/reclaim` | `back/api/src/modules/claims/routes.ts:415` | 재청구(A03) |
| DELETE `/claims/:id` | `claims/routes.ts:448` | 청구 삭제(soft) |
| GET `/audit` | `back/api/src/modules/tenants/routes.ts:284` | 감사 로그 열람 |
| GET·POST `/tenant/support-access`, POST `/:id/revoke` | `back/api/src/modules/members/routes.ts:150,193,239` | 대리 접속 승인 |

여기에 `/health`를 더하면 77개 중 10개를 화면이 쓰지 않는다.

## 2. 필요한데 없는 화면

사용자 약어: 설=설계사, 관=조직 관리자(owner·admin), 고=고객(공개 링크), 운=운영자.

### 2-1. 청구 흐름

| 화면 | 사용자 | 근거 | API | 우선 | 결정 대기 | 규모 |
|---|---|---|---|---|---|---|
| **청구 문서 생성(PDF)·문서 준비 완료** | 설 | scope F12(`plan/scope-draft.md:73`), TASK-072(`plan/tasks.md:232`). 화면이 없어 청구가 `signed`에서 멈춘다(1-1의 documents·document-ready 미호출) | 있음(등록·전이). PDF 조립은 브라우저 구현 필요 | **P0** | **N28**(생성 위치, `decisions.md:499`) | L |
| **청구서 전달(다운로드·수동 발송)·전달 상태 입력** | 설 | scope F13(`scope-draft.md:74`), TASK-074 변형 0(`tasks.md:233`), outbox 생산자 0(`refactor/outbox-status.md` §1) | 없음(delivery 모듈 없음) | **P0** | **N19**(채널, `decisions.md:462`), N28 | L |
| 청구 상태 추적(대상별 전송·실패 탭) | 설 | scope F15 3탭(`scope-draft.md:76`). 대상 상태 배지는 있다(`ClaimDetailPage.tsx:204`) | 일부(조회는 있음, 전달 상태 갱신 없음) | P1 | N19 | M |
| 첨부·문서 열람(복호화 미리보기) | 설 | F11(`scope-draft.md:72`), GET `/files/:id/key` 미호출 | 있음 | P1 | - | M |
| 서명 열람 | 설 | F10(`scope-draft.md:71`), stroke API 미호출 | 있음 | P2 | - | S |
| 재청구 | 설 | A03(`scope-draft.md:95`, "MVP 편입 후보") | 있음(`claims/routes.ts:415`) | P1 | - | S |
| 청구 삭제 버튼 | 설 | F15 "soft 삭제"(`scope-draft.md:76`) | 있음 | P1 | - | S |
| 일괄 전송·청구내역 엑셀·고객별 이력 | 설 | A05·A07·A08(`scope-draft.md:96-99`), TASK-077(`tasks.md:237`) | 없음 | P2 | N19 | M |

### 2-2. 계정·기기·세션 (`refactor/account-lifecycle.md` §2-1)

| 화면 | 사용자 | 근거 | API | 우선 | 결정 대기 | 규모 |
|---|---|---|---|---|---|---|
| 내 정보 수정(이름·전화·회사·부서·직무) | 설 | account-lifecycle §2-1. DB 권한만 있음(`back/db/migrations/0002_m2_tenancy_auth.sql:313`) | 없음 | P1 | - | S(API 포함 M) |
| 이메일 변경 | 설 | account-lifecycle §2-1, UPDATE 권한 없음(`0002:313`) | 없음 | P2 | 질문 6 | M |
| 비밀번호 변경(로그인 상태) | 설 | 관례. 재설정 경로만 있음(`0010_m9_auth_functions.sql:134`) | 없음 | P1 | 질문 6 | M |
| 탈퇴(계정 삭제) | 설 | 규정 없음(account-lifecycle §1-1). S08(`scope-draft.md:90`) | 없음 | P2 | **N41**, 질문 1~3 | L |
| TOTP 해제·재설정 | 설·운 | D-002b `totp_disable`(`decisions.md:111-117`), scope §5-8 "백업 코드 또는 운영자 본인확인"(`scope-draft.md:284`) | 없음 | P1 | 질문 7 | M |
| 복구 코드 재발급 | 설 | D-002b `mfa_recovery_code`. 등록 때 1회만 보여 준다 [추정: `SecurityPage.tsx` TotpSection] | 없음 | P1 | - | S |
| **기기 관리(목록·폐기·새 기기 승인)** | 설 | D-024, TASK-038(`tasks.md:163`). 화면 문구 "새 기기를 추가하려면… (준비 중)"(`SecurityPage.tsx:170`) | 일부(GET `/devices`만, 폐기·승인 없음) | **P0** | **N29**(`decisions.md:501`), N25 | L |
| 키 분실 선언·덮어쓰기·재입력 표시 | 설 | D-024, TASK-039(`tasks.md:164`) | 없음 | P1 | **N31**(`decisions.md:503`), N25 | L |
| 전체 기기 로그아웃 | 설 | account-lifecycle §2-1. 비밀번호 재설정만 전 세션을 폐기(`0010:147`) | 없음 | P1 | - | S(API 포함 M) |

### 2-3. 조직

| 화면 | 사용자 | 근거 | API | 우선 | 결정 대기 | 규모 |
|---|---|---|---|---|---|---|
| 조직 탈퇴(본인) | 설 | account-lifecycle §2-2. DB 권한만(`0002:319`) | 없음 | P1 | 질문 4 | M |
| 구성원 제거 | 관 | 권한 `member.manage`(`0004_m2a_audit.sql:163`), account-lifecycle §2-2 | 없음 | P1 | 질문 4(N30) | M |
| 소유권 이전 | 관(owner) | D-030 2(`decisions.md:303`). 함수 없음 | 없음 | P1 | 질문 5 | L |
| 조직 해지·반출 | 관(owner) | S08(`scope-draft.md:90`), TASK-084(`tasks.md:254`, 착수 금지) | 없음 | P2 | **N41** | L |
| 초대 목록·재발송·취소 | 관 | S01 초대(`scope-draft.md:83`). 보내기만 있다(`tenants/routes.ts:232`) | 없음(목록 GET 없음) | P1 | - | M |
| 대리 접속 승인·회수 | 관 | D-030 3(`decisions.md:305`), S02(`scope-draft.md:84`) | 있음(`members/routes.ts:150-239`) | P2(지원 운영 시작 시) | - | S |
| 조직 정보 수정(이름) | 관 | `GRANT UPDATE (name) ON app.tenant`(`0002:306`) | 없음 | P2 | - | S |

### 2-4. 운영자·관리자(CMS성)

| 화면 | 사용자 | 근거 | API | 우선 | 결정 대기 | 규모 |
|---|---|---|---|---|---|---|
| 최소 admin(보험사 조회·팩스번호 수정) | 운 | D-045 "최소 admin은 오픈 뒤 별도 트랙"(`decisions.md:402-405`), TASK-023·053(`tasks.md:149,206`), S06(`scope-draft.md:88`) | 없음(admin 앱 없음) | P1 | - | L |
| 기준 데이터·양식(템플릿·좌표) 편집 | 운 | D-017(`decisions.md:238`), D-045 "범용 CMS는 없다" | 없음 | P2 | - | L |
| 테넌트·요금제·사용량 | 운 | S04·S06(`scope-draft.md:86,88`), D-034 | 없음 | P2 | N6 잔여 | M |
| TOTP 재설정(본인확인 후) | 운 | scope §5-8(`scope-draft.md:284`) | 없음 | P1 | 질문 7 | M |

오픈 시점의 기준 데이터는 화면 없이 `data/` + `seed:import`로 넣는다(D-045). 그래서 운영 화면은 P0이 아니다. 다만 보험사 데이터 작성 주체가 미정이면 오픈이 막힌다(`REFACTOR_PLAN.md:668`). 이것은 화면이 아니라 데이터 문제다.

### 2-5. 동의·감사·알림

| 화면 | 사용자 | 근거 | API | 우선 | 결정 대기 | 규모 |
|---|---|---|---|---|---|---|
| 고객 동의 관리 | 설 | F06(`scope-draft.md:66`), TASK-044(`tasks.md:190`). 고객 상세 안에 기록·철회가 있다(`features/customers/consents.ts`) | 있음 | **있음**(보강 P2: 철회 증빙 PR-017 N2) | N42 | - |
| 감사 로그 열람 | 관·설(본인) | S03 "테넌트 관리자·본인이 열람"(`scope-draft.md:85`) | 있음(`tenants/routes.ts:284`) | P1 | - | M |
| 알림·메일 설정 | 설 | 근거 문서 없음. 메일은 재설정·초대 2종뿐(`auth/routes.ts:376`, `tenants/routes.ts:275`) | 없음 | P2 | F17 벤더(N35) | S |
| 문자·알림톡 발송(서명 링크) | 설 | F17(`scope-draft.md:78`). 지금은 링크를 화면에 보여 준다 [추정] | 없음 | P2 | N35 | M |

### 2-6. 정적·오류 페이지

| 화면 | 사용자 | 근거 | API | 우선 | 결정 대기 | 규모 |
|---|---|---|---|---|---|---|
| **이용약관·개인정보처리방침(공개) + 가입 시 동의** | 전원 | S07(`scope-draft.md:89`), TASK-083(`tasks.md:253`), `REFACTOR_PLAN.md:623` "약관·처리방침(TASK-083)은 사용자가 판단" | 없음(동의 기록 API 없음) | **P0** [추정: 실제 고객 개인정보를 받는 서비스는 처리방침 공개가 필요한 것으로 보임. 법률 판단 아님] | 문구는 사용자 판단 | S(정적) / M(동의 기록 포함) |
| 공개 404(로그인 전) | 전원 | `*`가 RequireAuth 안에만 있다(`routes.tsx:91-105`). 로그인 전에 잘못된 주소로 오면 /login으로 보내진다 [추정] | - | P2 | - | S |
| 오류 화면(Error Boundary) | 전원 | `ErrorBoundary`·`errorElement`가 0건(front/web/src grep) | - | P1 | - | S |
| 점검 중 화면 | 전원 | 0건(grep "점검·maintenance·503"). 배포는 `up -d`(R61, `REFACTOR_PLAN.md:586`) | - | P2 | - | S |

## 3. 흐름이 끊기는 곳

| 경로 | 막히는 지점 | 근거 | 관련 화면 |
|---|---|---|---|
| 청구 작성 → 서명 완료 | 문서 생성·전달 화면이 없어 `signed`에서 멈춘다. 보험사에 보낼 방법이 앱에 없다 | 1-1, outbox-status §1 | 2-1 P0 2건 |
| 두 번째 기기(폰)에서 로그인 | 키가 없어 민감 정보를 열 수 없다. 승인 경로가 "준비 중"이다 | `SecurityPage.tsx:170` | 2-2 기기 관리 |
| 유일한 기기의 브라우저 데이터 삭제 | 분실 선언·덮어쓰기가 없어 민감 필드를 영구히 못 쓴다. "관리자에게 문의"로 끝나는데 관리자도 처리 수단이 없다 | `SecurityPage.tsx:173`, D-024 | 키 분실 선언 |
| TOTP 기기 분실 + 복구 코드 분실 | 로그인 불가. 운영자 재설정 절차·화면이 없다 | scope §5-8(`scope-draft.md:284`) | TOTP 재설정(설·운) |
| 마지막 owner가 나가려 함 | 이전 기능이 없고, 트리거가 이탈을 막는다 | `0002:279-284`, account-lifecycle §3-5 | 소유권 이전 |
| 초대 만료·메일 분실 | 초대 목록이 없어 상태를 볼 수 없다. 다시 보내는 것만 된다 [추정: 같은 이메일 재초대가 허용되는지는 확인하지 않음, 미검증] | `tenants/routes.ts:232` | 초대 목록 |
| 구성원 퇴사 | 내보낼 수 없다. 역할 변경만 된다 | account-lifecycle §2-2 | 구성원 제거 |
| 렌더 중 예외 | 오류 화면이 없어 흰 화면이 된다 [추정] | Error Boundary 0건 | 오류 화면 |
| 비대면 링크 회수 후 | 청구가 awaiting_signature로 남는다(의도 확인 필요) | `refactor/defects.md:19` A-4 | 청구 상세(기존) |

## 4. 요약

| 우선 | 개수 | 화면 |
|---|---|---|
| **P0** | 4 | 청구 문서 생성(L, N28), 청구서 전달·상태 입력(L, N19·N28), 기기 관리(L, N29·N25), 약관·처리방침 + 가입 동의(S~M, 추정 판정) |
| P1 | 18 | 청구 상태 추적, 첨부 열람, 재청구, 청구 삭제, 내 정보 수정, 비밀번호 변경, TOTP 해제·재설정, 복구 코드 재발급, 키 분실 선언, 전체 로그아웃, 조직 탈퇴, 구성원 제거, 소유권 이전, 초대 목록, 최소 admin, 운영자 TOTP 재설정, 감사 로그 열람, 오류 화면 |
| P2 | 13 | 서명 열람, 일괄 전송·엑셀·이력, 이메일 변경, 탈퇴, 조직 해지·반출, 대리 접속, 조직 이름, 기준 데이터 편집, 테넌트·요금제, 알림 설정, 문자 발송, 공개 404, 점검 화면 |

합계 35개. 규모(추정): S 13, M 13, L 9. 이미 있는 화면 보강(동의 관리)은 개수에서 뺐다.

**결정이 필요한 것**
- P0를 막는 결정: **N28**(PDF 생성 위치), **N19**(전달 채널), **N29**(다중 기기), N25(MFA 필수 여부)
- P1을 막는 결정: N31(덮어쓰기 규칙), account-lifecycle §4 질문 4~7(탈퇴자 고객, 이전 규칙, 수정 범위, TOTP 재설정)
- P2: N41(해지·파기), N35(문자 벤더), N6 잔여(과금)
- 오픈 범위 확인: R54가 서명에서 끝난다. **문서 생성·전달을 오픈에 넣을지** 정해야 한다. 넣지 않으면 P0 2건은 P1이 되지만, 앱만으로는 청구를 끝낼 수 없다.
- D-037 부칙: 오픈 전에 새 front feature를 넣으면 R47(RTK)을 먼저 당겨야 한다(`decisions.md:359`). P0 화면을 오픈 전에 만들면 R47 비용이 앞당겨진다.

참고: bocare에는 보상관리 아래 청구 작성 → 청구내역(전송 결과) 흐름이 있다(`info/2026-11-03_bocare-site-analysis.md:159-209`). 우리 앱에서 빠진 단계는 "청구서 생성·전송"과 그 결과 목록이다. 그 밖의 bocare 화면(웹매거진, 일정, 상담 등)은 D-036에 따라 후순위로 보존한다.
