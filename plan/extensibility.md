# 확장성 설계 (v0.1)

| 버전 | 일자 | 변경 요약 | 작성 |
|---|---|---|---|
| v0.1 | 2026-11-04 | 최초 작성(D-014): 변경 영역별 수정 위치·호환 규칙, 지금/나중 확장점 구분과 MVP 비용, 데이터 확장·벤더 포트·스키마 변경·플래그·API 버저닝·패키지 경계·아웃박스·테스트 안전망 | 아키텍트 |
| v0.2 | 2026-11-04 | D-008(Fastify)·D-010a(CSS Modules)·D-011(웹뷰 셸)·D-012(단계별 배포) 반영: §1 프론트·팩스 행 개정 + 인프라 행 추가, §2 E1을 '전달 채널 포트'로 일반화(D-003 재검토 대비, 비용 변동 없음), §5 `DeliveryPort` 스케치 추가, §7·§8 웹뷰 셸 반영 | 아키텍트 |
| v0.3 | 2026-11-04 | 승인 상태 표기만 갱신: §2-1 E1~E9 승인됨(D-016, 추가 공수 6~9일 범위 고정), 데이터 변경 경로 승인됨(D-017). 본문 내용 변경 없음 | 아키텍트 |
| v0.5 | 2026-11-11 | D-024(기기 보관 키, 브라우저 복호화) 최소 반영: §8 R4 개정(`packages/crypto-core` 브라우저 사용 허용, `packages/db`(현 `back/db`)만 금지), §5-1 `DocumentHandle` 평문화 위치·어댑터 위치 주석, §4-3 키 계층 변경 문구, §2-2 Redis 행 문구 | 아키텍트 |
| v0.6 | 2026-11-11 | Q-P7(N38 미결): §8 의존 그림에서 `apps/crypto-worker` 제거, `modules/sensitive` 격리 규칙 R9 추가, §5-1 어댑터 위치 주석 갱신 | 아키텍트 |
| v0.7 | 2026-11-18 | D-035(암호 포트 위치 A): §8 그래프에 `packages/crypto-core ─> packages/shared/crypto-ports` 추가·하위 경로 import 규칙. D-027: §6 플래그 쓰기 주체 | 아키텍트 |
| v0.4 | 2026-11-11 | D-006a(V2 획일화): §1 모드 행을 '모드 재도입' 경로로 개정, §2-1 E9 대상 조정 제안(Master 확인 대기), §6 `simple_v1_mode` 삭제. D-023: §1에 네이티브 RN 화면용 토큰 생성 경로 행 추가 | 아키텍트 |
| v0.8 | 2026-11-20 | 2026-11-20 R10 경로 표기 정정: 현 구조 경로(`front/`·`back/`)로 치환, 과거 결정 경위 문장에 `(현 …)` 주석. 설계 내용·절 번호·제목 변경 없음. 추가 정정: apps/admin→front/admin, apps/mobile→front/mobile(R10 예약 이름), packages/query→front/query(예정, 주석 명기), R1 문구를 라이브러리/앱 기준으로 개정. 36행 어댑터 위치를 back/api/src/adapters/delivery/로, 215행 R4 apps/admin을 front/admin으로, 217행 R5 packages/query를 front/query(예정, R47 재검토)로 정정 | 아키텍트 |

- 상태: **설계 원칙 제안**. §2-1 "지금 넣을 확장점" E1~E9는 **승인됨(D-016)**, 보험사·템플릿·양식 변경 경로(§1·§3)는 **승인됨(D-017)**. 백엔드는 Fastify 확정(D-008), 앱은 Expo 웹뷰 셸(D-011, 조건부).
- 표기: **[추정]** 추론 / **[확인필요]** 추가 조사 / **지금** = MVP에 포함 / **나중** = 트리거 조건이 오면 추가.
- 관련: `plan/schema.md`(테이블), `plan/stack-proposal.md` §2-1(UI), §9(리포 구조), `plan/decisions.md` D-009·D-010·D-013·D-014.

## 0. 원칙
1. **자주 바뀌는 것은 데이터로**: 보험사·팩스번호·청구 템플릿·양식 좌표·코드값·요금제·플래그는 `ref.*` 테이블 + 시드 파일. 코드 배포 없이 바꿀 수 있어야 한다.
2. **바깥 세계는 포트 뒤로**: 팩스·문자·KMS·스토리지·PG는 인터페이스(포트) + 어댑터. 도메인 코드는 벤더 이름을 모른다.
3. **게시된 것은 불변, 새 버전 발행**: 템플릿·양식·동의서·암호문 형식·API 버전. 기존 데이터는 자기가 만들어진 버전을 계속 참조한다.
4. **넓히고 → 옮기고 → 좁힌다**(expand→migrate→contract). 한 배포에서 이름 변경·삭제를 하지 않는다.
5. **과설계 금지**: 두 번째 구현체가 실제로 생기기 전엔 추상화를 일반화하지 않는다. 단, 나중에 바꾸면 데이터 마이그레이션이 필요한 결정(형식 버전 필드, 권한 이름, 이벤트 기록)은 지금 싸게 넣는다.

---

## 1. 변경 영역별 표: 무엇이 바뀌는가 → 어디만 고치면 되는가 → 호환 규칙

| 영역 | 예상 변경 | 수정 위치(이것만) | 마이그레이션·하위호환 규칙 |
|---|---|---|---|
| 보험사 추가·정보 변경 | 신규 보험사, 팩스번호 변경, 팩스 미지원 전환, 가상팩스 | `data/insurers/*.json` → 검증 CLI → import 잡(`ref.insurer`, `ref.insurer_line`). 운영자 콘솔은 팩스번호·`verified_at` 수정(N17 → **승인됨, D-017**) | 행 삭제 금지, `active=false`·`fax_unsupported_since`로 비활성. 진행 중 청구는 `claim_target.fax_number_snapshot`을 쓰므로 영향 없음. 변경은 감사 로그(`flag_change`와 같은 운영자 행위로 기록) |
| 보험사 청구 양식 변경 | 보험사가 청구서 PDF 개정, 좌표 이동 | `data/claim-forms/<insurer>/<line>/v<N>/{base.pdf, field_map.json}` → 새 `ref.claim_form_layout` 버전 `published` | 게시 후 불변. 새 버전 게시 시 구 버전 `retired`, 이미 생성된 `claim_document.form_layout_id`는 구 버전 유지. 미전송 청구는 문서 재생성 시 최신 게시 버전 사용 |
| 업권 추가 | 예: 자동차, 여행자 | ① `app.insurance_line` ENUM 값 추가(`ALTER TYPE ... ADD VALUE`) ② 템플릿 시드 ③ `insurer_line` 시드 ④ 플래그 `line_<code>`로 노출 제어 ⑤ 위자드의 업권 레지스트리에 항목 1개 | ENUM 값은 추가만, 삭제·이름 변경 금지. 공통 컬럼 변경 없음(D-013 하이브리드). 업권 전용 UI가 필요하면 템플릿 `widget` 키로 지정된 위젯 1개 추가 |
| 청구 필드 추가 | 업권 템플릿에 필드 추가, 필수 여부 변경 | `ref.claim_template` 새 버전(schema jsonb) + 해당 `field_map`. 코드는 수정 없음(템플릿 엔진이 렌더·검증) | 기존 청구는 고정된 `template_id`로 계속 검증·렌더. 필드가 **필터·집계·상태 전이**에 쓰이게 되면 고정 컬럼으로 승격(§4-2). 민감 필드는 `sensitive:true` → `values_enc`로 자동 분리 |
| ~~V1/V2 모드 변경~~ → 청구 모드 재도입 (v0.4, D-006a로 V2 단일) | 현재 모드 개념 없음. 나중에 간편 모드 등이 필요해지면 | ① `app.claim_mode` ENUM 신설 ② `claim.mode`·`claim_template.mode` nullable 추가(expand) ③ 기존 행 backfill `'v2'` 후 NOT NULL(contract) ④ UI 모드 레지스트리 | 지금 컬럼을 두지 않아도 재도입 비용은 컬럼 추가 + 단일 값 backfill로 작다(과설계 금지 원칙 §0-5). V1 사고구분은 템플릿 선택 필드 `claim_item`으로 이미 수용 |
| 전달 채널 교체·추가 (D-003 재검토, N19) | 팩스 벤더 API ↔ 외부 대행자 수동 발송 ↔ 이메일/보험사 앱 ↔ 설계사 본인 발송, 벤더 교체 | `back/api/src/adapters/delivery/<channel>/` 어댑터 1개 추가 + 보험사·테넌트별 채널 설정(`ref.insurer_line` 채널 속성, 테넌트 플래그) | 전송 기록을 `transmission(channel, ...)`으로 일반화해 두면(scope-draft §9-5) 진행 중 건은 자기 채널로 완료. 팩스 발신번호는 벤더별 재인증 필요(이관 불가). 평문 수신자가 바뀌는 채널 추가는 **암호화·위탁 검토 게이트** 통과 후(§5) |
| 문자·알림톡 벤더 교체 | 팝빌 → 솔라피 등 | 메시지 어댑터 1개 + `message_dispatch.template_code` 매핑(벤더별 알림톡 템플릿 코드) | 알림톡 템플릿은 벤더·카카오 승인 재진행 필요. 내부 템플릿 키(`sign_request_v1`)와 벤더 코드를 분리 저장 |
| 요금제 | 가격·포함량 변경, 신규 플랜, 사용량 종류 추가 | `ref.plan` 행 추가(가격 변경은 새 plan id). 사용량 종류는 `app.usage_kind` ENUM 추가 + 계량 지점 1곳 | 기존 구독은 자기 `plan_id` 유지, 전환은 다음 주기부터. `usage_record`는 append-only라 과거 청구서 재계산 불변 |
| 권한 역할 | 역할 추가(예: 지점장), 권한 세분화 | `ref.role_permission`(역할→권한 행) 시드만 수정. 코드·RLS는 **권한 이름**만 검사(`app.role_can('claim.send')`) | 권한 이름은 추가만, 의미 변경 금지. 역할 ENUM 추가 시 `role_permission` 행 동시 추가. 테넌트별 커스텀 역할은 나중 |
| 프론트 컴포넌트·디자인 토큰 (D-010a, D-018) | 색·여백 변경, 컴포넌트 외형 변경, 새 variant | 전역: `front/design-tokens/tokens.json`만(빌드로 CSS 변수 재생성). 개별: `front/ui/src/components/<name>/`의 `<name>.module.css`(+ variant 타입이 바뀌면 `<name>.tsx`)만 (`stack-proposal.md` §2-1) | 기존 variant 의미 변경 금지 → 새 `data-variant` 값 추가. 의미 토큰 이름은 유지하고 값만 변경. 컴포넌트 CSS는 의미 토큰만 참조(stylelint). 토큰 삭제는 사용처 0 확인 후 |
| 네이티브 RN 화면용 토큰 (v0.4, D-023) | 셸에 네이티브 화면이 생길 때(오프라인·로드 실패 화면, 향후 네이티브 전용 화면) | `front/design-tokens` 빌드에 RN 타깃 1개 추가: tokens.json → `tokens.native.ts`(값이 해석된 JS 객체, `var()` 참조 없음) → `StyleSheet`에서 import | 웹 UI는 웹뷰가 렌더하므로 CSS Modules·CSS 변수 그대로 동작(변경 없음). RN은 CSS 변수·CSS Modules를 지원하지 않으므로 같은 의미 토큰 이름을 JS 키로 생성. 원천은 tokens.json 하나(D-018), 생성물 직접 수정 금지 |
| 앱 셸 (D-011) | 네이티브 기능 추가(푸시 종류, 딥링크 경로), 브릿지 메시지 추가 | `front/mobile`의 브릿지 핸들러 + `front/web/src/platform/`의 대응 호출 1쌍 | 웹 화면 변경은 셸 재배포 불필요(원격 URL). 브릿지 메시지 type은 추가만, 의미 변경 시 새 type. 셸은 `bridgeVersion`을 웹에 알려 웹이 기능 감지 |
| 배포 위치·DB 분리 (D-012) | Lightsail → EC2, PG 같은 서버 → 별도 DB | 환경변수(`DATABASE_URL_*`, 객체 저장소·KMS 설정)와 `infra/`만 | stack-proposal §5-1 DB1~DB9. 앱 코드 변경 0이 목표. RP ID(도메인)는 불변 |
| API 버전 | 응답 필드 변경, 엔드포인트 개편 | 비파괴 변경: 같은 `/v1`에 필드 추가. 파괴 변경: `/v2` 라우트 추가, `/v1`은 어댑터로 유지 | §7. 웹뷰 셸은 웹을 원격 로드하므로 웹·API는 동시 배포 가능. 단 셸 자체(브릿지)는 구버전 앱이 남으므로 최소 지원 셸 버전 헤더 |
| 암호문 알고리즘·형식 | AES-GCM → 다른 AEAD, HPKE 스위트 변경 | `packages/crypto-core`의 `alg_id`/`fmt_version` 분기에 새 구현 추가 | 복호화는 구·신 모두 지원, 쓰기만 신 버전(§4-3). 골든 테스트 벡터 버전별 유지 |
| 동의서·약관 | 문구 개정 | `ref.consent_document` 새 버전 | 기존 `consent_record`는 구 버전 참조 유지. 재동의 필요 여부는 문서 메타(`requires_reconsent`)로 |

---

## 2. 지금 넣을 확장점 vs 나중에 추가 (N16 → **승인됨, D-016**)

### 2-1. 지금 (MVP 포함) — **승인됨(D-016)**. 추가 공수 승인 범위 **6~9일 고정** [추정, 1인 기준]. 초과 예상 시 착수 전 재승인
| # | 확장점 | 이유(나중에 넣으면 비싼 이유) | 비용 [추정] |
|---|---|---|---|
| E1 | **전달 채널 포트(`DeliveryPort`)** + 메시지 포트 + 어댑터 + Fake 어댑터 (§5). v0.2: 팩스 전용 `FaxPort`에서 일반화(D-003 재검토 대비) | 도메인 코드에 벤더 SDK·채널별 분기가 퍼지면 교체 시 전면 수정. 전달 방식 자체가 미정(N19)이라 지금 일반화하는 비용이 가장 낮다. Fake는 테스트·로컬 개발에 어차피 필요 | 1~1.5일(변동 없음 [추정]) |
| E2 | **트랜잭션 아웃박스** `app.outbox_event` + 디스패처(큐 소비자) (§9) | 상태 변경과 후속 작업(팩스 제출·문자·계량·감사)의 정합성. 나중에 넣으면 기존 직접 호출을 전부 바꿔야 함 | 1~1.5일 |
| E3 | **권한 이름 기반 인가**: `ref.role_permission` + `app.role_can()` + 공유 권한 상수 | 역할명이 RLS·코드에 하드코딩되면 역할 추가마다 정책 재작성 | 0.5~1일 |
| E4 | **템플릿 버전 규율**: `schemaVersion` 필수, 게시 후 불변 트리거, `data/` 시드 검증 CLI(zod) | 템플릿은 가장 자주 바뀐다. 불변 규칙 없이 게시본을 고치면 과거 청구 렌더가 깨짐 | 1~1.5일 |
| E5 | **기능 플래그 노출**: 기존 `ref.feature_flag`를 API(`/v1/me/features`)·클라이언트 훅으로 노출 | 테이블은 이미 있음(schema §3-2). 업권·모드 단계 배포(Q-N7)에 바로 사용 | 0.5일 |
| E6 | **API `/v1` 접두사 + OpenAPI 자동 생성 + 파괴 변경 검사(CI diff)** | 나중에 접두사를 붙이면 모든 클라이언트 수정 | 0.5~1일 |
| E7 | **패키지 경계 lint**(dependency-cruiser 또는 ESLint boundaries) (§8) | 경계는 처음에 강제하지 않으면 바로 무너짐 | 0.5일 |
| E8 | **안전망 테스트 4종**: 마이그레이션 0→최신 적용 + 시드, 테넌트 격리 자동 수집, 상태 전이 표 기반, 암호문 골든 벡터 (§10) | 격리·전이는 schema.md에 이미 요구됨. 골든 벡터는 형식 버전 병행의 전제 | 1~1.5일 |
| E9 | ~~`ref.claim_mode_policy`(모드별 최대 대상 수·서명 방식) 데이터화~~ → **v0.4 대상 조정 제안(Master 확인 대기)**: D-006a로 모드가 사라져 원래 목적 소멸. 대안 (a) `ref.claim_line_policy`(업권별 최대 대상 수·서명 방식 허용) 데이터화 (b) E9 제외(대상 수 3은 CHECK로 충분, 업권별 차이가 생기면 그때 추가) | 아키텍트 추천 (b): 두 번째 값이 아직 없음(§0-5). (b) 채택 시 D-016 공수 0.5일 감소 | 0.5일 → (b) 0일 |

이미 schema v0.2에 들어 있어 추가 비용 없는 확장점: `ref.*` 마스터·코드 테이블, `claim.template_id` 고정, `claim_form_layout` 버전, 봉투의 `fmt_version`/`alg_id`, `kms_key_version`, `vendor` 컬럼, `vendor_event` 멱등, `tenant_feature_flag`, `ref.claim_status_transition`, `usage_record` append-only.

### 2-2. 나중 (트리거 조건이 오면 추가)
| 확장점 | 트리거 조건 | 그때의 수정 위치 |
|---|---|---|
| 운영자 콘솔 템플릿·양식 좌표 **편집 UI**(PDF 위 드래그) — D-017로 '나중' 유지 확정 | 양식 변경이 월 수 회 이상, 또는 비개발 운영 인력 투입 | `front/admin` 신규 화면. 데이터 모델은 그대로(E4 덕분) |
| 다중 팩스 벤더 동시 운용·장애 시 자동 전환 | 벤더 장애가 실제 발생, 또는 원가 협상 | 라우팅 어댑터 1개(포트 뒤) |
| 테넌트 커스텀 역할 | 조직 테넌트가 요구 | `app.tenant_role_permission` 테이블 추가, `role_can()` 내부만 변경 |
| 다크모드·테넌트 브랜딩 | 요구 발생 | 토큰에 `[data-theme]` 세트 추가(컴포넌트 수정 없음) |
| Storybook/Ladle | 컴포넌트 40개 이상 또는 designer 검수 빈번 | `front/ui`에 스토리 추가 |
| 외부 웹훅·공개 API | GA 전산 연동 요구 | 아웃박스 이벤트를 외부 구독자로 팬아웃 |
| Redis·수평 확장 | API 인스턴스 2대 이상 | 속도 제한·세션 캐시 어댑터 교체. ~~해제 세션은 crypto 워커 단일 유지 원칙 재검토~~ (v0.5: 서버 해제 세션 없음, D-024. refresh 토큰 테이블은 DB라 수평 확장 영향 없음) |
| 감사 로그 파티셔닝 | 월 수백만 행 [추정] | `audit.audit_log` 월 파티션 |
| `/v2` API | 파괴 변경이 3건 이상 누적 | §7 |
| i18n | 해외·외국인 설계사 요구 | 문자열 추출(지금은 한국어 하드코딩 허용, 단 문자열은 컴포넌트 props로 받는 패턴 유지) |

**하지 않을 것**: 마이크로서비스 분리, 이벤트 소싱, 범용 플러그인 시스템, EAV 필드 저장, GraphQL. 이 규모(1인~소수, 단일 EC2)에서 이득보다 비용이 크다.

---

## 3. 데이터로 확장: 보험사·템플릿·양식 파이프라인

```
data/insurers/*.json ─┐
data/claim-templates/<line>/<mode>/v<N>.json ─┼─> validate CLI (zod, packages/shared) ─> import 잡 ─> ref.* (upsert, 게시본은 insert-only)
data/claim-forms/<insurer>/<line>/v<N>/ ──────┘        └─ 실패 시 전체 롤백, 리포트
```
- 원천은 **리포의 `data/`**(리뷰·이력·AI 수정 용이). DB의 `ref.*`는 원천의 투영이다. 운영자 콘솔에서 직접 바꾸는 값(팩스번호 긴급 수정)은 변경 이력을 남기고 주기적으로 `data/`로 역반영(export 명령) [제안].
- 템플릿 schema 필수 키: `schemaVersion`(템플릿 DSL 버전), `fields[].key`(불변 식별자), `sensitive`, `required_when`, `codeGroup`. DSL 자체가 바뀌면 `schemaVersion`으로 엔진이 분기.
- 필드 `key`는 영구 식별자: 라벨은 바꿔도 key는 바꾸지 않는다. key 변경이 필요하면 새 key 추가 + 구 key deprecated.
- 게시 규칙: `draft → published → retired`. `published` 행의 `schema`/`field_map` UPDATE는 DB 트리거로 차단.
- 배포 없는 반영: import 잡은 운영자 콘솔 버튼 또는 CLI로 실행. 코드 배포는 템플릿 **DSL** 확장(새 필드 타입·위젯)일 때만 필요.

---

## 4. 스키마 변경 규칙

### 4-1. 일반
- 운영 DB는 **전진 수정만**(down 마이그레이션은 dev 전용, schema.md §7).
- 모든 마이그레이션은 **이전 버전 앱과 동시에 동작 가능**해야 한다(배포 중 구·신 프로세스 공존).
- 새 테넌트 테이블 체크리스트: `tenant_id NOT NULL` → RLS ENABLE+FORCE → `tenant_isolation` 정책 → GRANT(열 단위 `_enc` 규칙) → 격리 테스트 자동 포함 확인(테이블 자동 수집이므로 누락 시 실패).
- ENUM vs 코드 테이블: **시스템 상태(코드 분기가 있는 값)는 ENUM**, 업무 분류(라벨만 다른 값)는 `ref.code`. ENUM 값은 추가만 허용.

### 4-2. expand → migrate → contract
| 단계 | 배포 | 예: `claim.values->>'hospital_name'`을 고정 컬럼으로 승격 |
|---|---|---|
| expand | 1 | `ALTER TABLE ADD COLUMN hospital_name text NULL` (기본값 없는 NULL 추가 = 잠금 최소) |
| migrate | 2 | 앱이 양쪽에 쓰기(dual write), 배치로 backfill, 읽기를 새 컬럼으로 전환 |
| contract | 3 | jsonb 키 쓰기 중단, 필요하면 NOT NULL·인덱스(`CREATE INDEX CONCURRENTLY`), 구 키 제거 |
- 이름 변경 = 새 컬럼 추가 + 위 3단계(직접 `RENAME` 금지).
- `values_enc` 내부 민감 필드는 서버가 평문을 볼 수 없으므로 backfill 불가 → 승격 대상 아님(schema.md §3-5).

### 4-3. 암호문 형식 버전 병행
- 봉투 헤더의 `fmt_version`·`alg_id`가 판별자. `packages/crypto-core`는 **읽기: 지원 목록 전체 / 쓰기: 현재 버전 1개**.
- 신 버전 도입 순서: (1) 읽기 지원 배포 (2) 골든 벡터 추가 (3) 쓰기 전환 (4) 구 버전 암호문은 다음 쓰기·해제 세션 중 지연 재암호화 또는 그대로 둠 (5) 구 버전 0건 확인 전까지 읽기 지원 제거 금지.
- 키 계층 변경(D-013 이후): ~~사용자 키쌍 회전·승계·KMS 페퍼 버전 교체~~ → v0.5(D-024): 기기 추가·폐기·(N30 채택 시) 승계는 모두 **`data_key_wrap` 행만** 추가·삭제하고 본문은 건드리지 않는다. 예외는 전 기기 분실(덮어쓰기: 본문 NULL 후 재입력).

---

## 5. 벤더 포트-어댑터

인터페이스 스케치(설계 합의용, 구현은 코더):
```ts
// packages/shared/ports/fax.ts  (도메인은 이 타입만 import)
interface FaxPort {
  registerSender(input: { tenantRef: string; number: string }): Promise<SenderRegistration>;
  send(input: { requestNo: string; senderNumber: string; receiver: string;
                pdf: ReadableStream<Uint8Array>; pageCount: number; reserveAt?: Date }): Promise<{ receiptNo: string }>;
  getStatus(receiptNo: string): Promise<FaxStatusResult>;   // 내부 fax_status로 정규화된 값
  cancel(receiptNo: string): Promise<'canceled' | 'not_cancelable'>;
  capabilities(): { cancelImmediate: boolean; reserve: boolean; resendDays?: number };
}
interface MessagePort {
  send(input: { requestNo: string; channel: 'sms'|'lms'|'alimtalk'; templateKey: string;
                to: string; vars: Record<string, string> }): Promise<{ receiptNo: string }>;
  getStatus(receiptNo: string): Promise<MessageStatusResult>;
}
```
#### 5-1. 전달 채널 일반화 (v0.2, D-003 재검토·N19 대비)
`FaxPort`는 `DeliveryPort`의 한 구현(팩스 벤더 어댑터) 안으로 들어간다. 도메인은 "이 대상(claim_target)의 문서를 이 채널로 인계하고, 상태를 추적한다"만 안다.
```ts
// packages/shared/ports/delivery.ts
type DeliveryChannel = 'fax_api' | 'manual_agent' | 'self_manual' | 'email' | 'insurer_portal';
interface DeliveryPort {
  channel: DeliveryChannel;
  capabilities(): {
    automaticStatus: boolean;          // 벤더 폴링/웹훅 vs 사람이 수기 입력
    cancel: 'none' | 'before_handoff' | 'reserved_only';
    plaintextRecipient: 'vendor' | 'agent' | 'planner' | 'insurer' | 'customer';  // 암호화 검토 대상 표시
    requiresHuman: boolean;
  };
  handOff(input: { transmissionId: string; target: DeliveryTarget;   // 수신 팩스번호/이메일/보험사 코드
                   document: DocumentHandle }): Promise<HandOffResult>; // 벤더 접수번호 또는 배정(assignment) id
  getStatus?(ref: string): Promise<DeliveryStatusResult>;              // automaticStatus=true 채널만
  cancel?(ref: string): Promise<'canceled' | 'not_cancelable'>;
}
// 수기 채널(manual_agent, self_manual)의 상태 변경은 포트가 아니라
// 도메인 명령 `recordDeliveryOutcome(transmissionId, outcome, evidenceFileId?)`로 들어온다(권한·감사 필수).
```
- `DocumentHandle`은 평문이 아니라 **암호화된 claim_document 참조**다. 평문화는 crypto 워커 안의 어댑터만 한다(벤더 스트리밍) 또는 수신자 공개키로 재래핑한다(대행자 채널, scope-draft §9-4).
  - v0.5(D-024): 서버는 평문화할 수 없다. 평문화는 **브라우저**에서만 일어나고, `fax_api` 어댑터는 브라우저가 업로드한 평문 PDF 스트림을 저장 없이 벤더로 중계한다. 재래핑(대행자)도 브라우저가 수행. 아래 어댑터 위치의 `apps/crypto-worker`는 `apps/api/src/modules/sensitive`(현 `back/api/src/modules/sensitive`, bz_crypto 풀)로 읽는다(v0.6, stack-proposal v0.5 §4-3, N38 미결).
- `plaintextRecipient`가 `vendor`·`planner` 외인 채널을 활성화하려면 **암호화·위탁 검토 게이트**(법률 검토 기록 + 기능 플래그)를 통과해야 한다.

- 어댑터 위치 [N38 추천안, 미결]: `back/api/src/modules/sensitive/adapters/delivery/{fax-popbill,manual-agent,self-manual,fake}`(평문 중계는 이 모듈만. 별도 프로세스 분리로 복귀하면 `apps/crypto-worker/adapters/delivery/...`(v0.6 제거 앱, 복귀 시 back/api 기준 재정의)), `back/jobs/adapters/...`(상태 폴링). 메시지는 평문 개인정보가 없으므로 api/jobs.
- 규칙: 벤더 응답 코드는 어댑터에서 내부 상태로 **정규화**, 원본은 `vendor_result_code`에만. `requestNo`(멱등 키)는 도메인이 생성. `capabilities()`로 UI가 "취소 가능" 버튼을 결정(팝빌 즉시 전송 취소 불가 같은 차이 흡수).
- 같은 패턴 적용 대상: `KeyProvider`(KMS/로컬 목, stack-proposal §8), `ObjectStore`(S3/MinIO), 나중에 `PaymentPort`, `OcrPort`.
- 계약 테스트: 동일 테스트 스위트를 Fake와 벤더 테스트베드(IsTest)에 모두 실행.

---

## 6. 기능 플래그
| 종류 | 예 | 저장 | 수명 |
|---|---|---|---|
| 릴리스 | `liability_line`, `line_<code>` (`simple_v1_mode`는 D-006a로 삭제) | `ref.feature_flag` + `tenant_feature_flag` | 전면 공개 후 제거(플래그 부채 방지: 생성 시 `description`에 제거 조건 기재) |
| 운영 킬 스위치 | `fax_send_enabled`, `untact_signature` | 동일 | 상시 |
| 법적 게이트 | `customer_rrn_storage`(N1) | 동일 + DB 트리거 강제 | 법률 자문 결과까지 |
| 요금제 권한 | 플랜별 기능 | **플래그가 아니라 `ref.plan.included`**에서 판정 | 상시 |
- 평가는 서버가 한다(클라이언트는 표시만). 변경은 감사 로그 `flag_change`.
- v0.7(D-027): `tenant_feature_flag` 쓰기는 운영자(bz_operator)와 마이그레이션 시드만. 테넌트 owner/admin(bz_app)은 읽기만 한다. 테넌트가 직접 고르는 설정이 필요해지면 플래그가 아니라 별도 테넌트 설정으로 설계한다.

---

## 7. API 버저닝·OpenAPI·공유 zod
- 경로 접두사 `/v1`. **비파괴**(필드·엔드포인트 추가, 선택 파라미터 추가)는 같은 버전. **파괴**(필드 삭제·이름·타입·의미 변경, 필수화)는 새 버전.
- 단일 원천: `packages/shared/schemas/*`의 zod → (a) API 입력 검증·응답 직렬화 (b) OpenAPI 생성 (c) 프론트 폼 검증 (d) 템플릿 시드 검증. 백엔드 프레임워크(N8) 결정과 무관하게 유지되는 구조.
- CI: 생성된 `openapi.json`을 커밋하고 이전 커밋과 diff → 파괴 변경 감지 시 실패(oasdiff 류 도구 [확인필요]).
- 응답은 **허용 목록 직렬화**(스키마에 없는 필드는 내보내지 않음) → 새 DB 컬럼이 실수로 노출되지 않는다(평문 유출 방지와 같은 장치).
- 클라이언트: `packages/shared/api-client`(생성 또는 수기) + `front/query`(예정) 훅. [주석: D-041(RTK Query) 이후 front/web/src/platform/api의 baseApi로 대체될 수 있음, R47에서 재검토] 웹·admin 공용(앱은 웹뷰 셸이 같은 웹을 띄우므로 별도 클라이언트 없음, D-011).

---

## 8. 모노레포 패키지 경계 (의존 방향)

```
front/web, front/admin ─> front/ui ─> front/design-tokens
        │                   
        └─> front/query(예정, R47 재검토) ─> packages/shared
back/api, back/jobs ─────────> packages/shared, back/db
front/web ─> packages/crypto-core (브라우저 암복호화, R4)
back/api/src/modules/sensitive ─> packages/crypto-core (헤더 검사 순수 함수만)
back/db ─> packages/shared (타입만)
packages/crypto-core ─> packages/shared/crypto-ports (포트 타입·필드 유형 id 표만, 하위 경로 import, D-035)
```
- v0.7(D-035): 암호 포트 **타입은 `packages/shared`의 `crypto-ports` 하위 경로**, **구현은 `packages/crypto-core`**. crypto-core는 `@bozone/shared/crypto-ports`만 import하고 `@bozone/shared` 배럴은 import하지 않는다(zod·템플릿이 암호 모듈 전이 의존으로 들어오는 것 방지, E7 lint로 강제). `crypto-ports`는 의존 0 순수 TS. shared → crypto-core 방향은 R2로 계속 금지(admin·mobile에 crypto-core가 전이되어 R4·R7을 우회하므로).
- v0.6(Q-P7, N38 미결): `apps/crypto-worker` 제거, 민감 경로는 `apps/api/src/modules/sensitive`(현 `back/api/src/modules/sensitive`, bz_crypto 풀). R9: 다른 api 모듈은 `modules/sensitive` 내부를 import하지 않고, bz_crypto 커넥션 풀은 이 모듈에서만 생성한다(N28 B/C·N19 (1) 서버 평문 중계 채택 시 별도 앱으로 떼어낼 수 있게 유지, stack-proposal §4-3).
| 규칙 | 내용 |
|---|---|
| R1 | 라이브러리(`packages/*`, `front/{ui,design-tokens,pdf}`, `back/db`)는 앱(`front/web`, `back/{api,jobs}`)을 import하지 않는다 |
| R2 | `packages/shared`는 아무 내부 패키지에도 의존하지 않는다(순수 TS: 스키마·타입·포트 인터페이스·템플릿 엔진·코드 상수). DOM·Node 전용 API 금지 |
| R3 | `front/ui`는 도메인(청구·고객)을 모른다. 도메인 컴포넌트는 `front/web/src/features/*` |
| R4 | ~~`packages/crypto-core`·`packages/db`(현 `back/db`)는 브라우저 앱에서 import 금지~~ → v0.5(D-024): `back/db`는 브라우저 앱 import 금지. `packages/crypto-core`는 **브라우저 전용 암복호화 모듈**로 `front/web`(설계사·고객 비대면 페이지)에서 사용하며 WebCrypto 외 Node 전용 API 금지. `front/admin`은 import 금지(운영자 화면에 복호화 경로 없음). 서버는 봉투 헤더 검사용 순수 함수만 사용 |
| R5 | 기능 간 import 금지: `features/claims`가 `features/customers` 내부를 직접 import하지 않고 `front/query`(예정, R47 재검토) 훅·공유 타입으로만 소통 |
| R6 | 벤더 SDK(`popbill`, AWS SDK)는 `adapters/` 폴더에서만 import |
| R7 | `front/mobile`(웹뷰 셸)은 `packages/shared`의 브릿지 메시지 타입만 import. UI·도메인 패키지 import 금지(D-011) |
| R8 | 웹뷰 브릿지 호출은 `front/web/src/platform/`에서만 |
- E7 lint로 CI에서 강제.

---

## 9. 이벤트·아웃박스
- `app.outbox_event(id, tenant_id, type, aggregate_type, aggregate_id, payload jsonb, created_at, dispatched_at, attempts)`. payload는 **ID와 비민감 메타만**(평문·암호문 금지, 감사 meta와 같은 허용 키 검사).
- 도메인 트랜잭션 안에서 상태 변경과 함께 insert → 디스패처(큐 소비자)가 처리 후 `dispatched_at`. 소비자는 멱등(`type + aggregate_id + 버전`).
- MVP 이벤트: `claim.signed`, `claim.document_ready`, `claim_target.queued`, `fax.delivered`, `fax.failed`, `sigreq.created`, `sigreq.submitted`, `usage.recorded`.
- 이벤트 type 이름은 `<aggregate>.<과거형>` + 스키마는 shared zod. 필드 추가만 허용, 의미 변경 시 새 type(`claim.signed.v2`).
- RLS: 디스패처는 `bz_jobs`로 이벤트의 `tenant_id` 컨텍스트를 설정한 뒤 처리.

---

## 10. 테스트로 확장 안전망
| 안전망 | 무엇을 막는가 | 방식 |
|---|---|---|
| 테넌트 격리 | 새 테이블 추가 시 RLS 누락 | `information_schema`에서 `tenant_id` 보유 테이블 자동 수집 → A 컨텍스트에서 B 데이터 CRUD 0행·오류 |
| 상태 전이 | 전이 추가·변경 시 불법 경로 | `ref.claim_status_transition` 표를 읽어 허용 쌍은 성공, 나머지 전 조합은 실패 검증(표 기반 생성) |
| 템플릿 스냅샷 | 템플릿·양식 새 버전이 기존 렌더를 깨뜨림 | 게시된 (template, layout) 조합마다 고정 픽스처로 PDF 렌더 → 페이지 이미지 스냅샷 비교. 게시본 불변이므로 스냅샷 변경 = 버그 |
| 템플릿 시드 검증 | 잘못된 JSON 게시 | 검증 CLI를 CI에서 `data/` 전체에 실행 |
| 마이그레이션 | 순서·의존 오류, 구버전 앱 비호환 | 빈 DB에 0→최신 + 시드 적용, 직전 릴리스 앱의 통합 테스트를 새 스키마에서 실행 [제안] |
| 암호문 골든 벡터 | 형식·AAD 변경이 기존 암호문을 깨뜨림 | `fmt_version`·`alg_id`별 고정 키·평문·암호문 벡터, 복호화 결과 고정 |
| 어댑터 계약 | 벤더 교체 시 동작 차이 | §5 동일 스위트를 Fake·테스트베드에 실행 |
| API 파괴 변경 | 클라이언트 깨짐 | OpenAPI diff(§7) |
| 로그 누출 | 새 엔드포인트에서 평문 로깅 | 가짜 주민번호 패턴 주입 후 로그·응답 검색(stack-proposal §8) |
