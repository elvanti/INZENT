# SE-06 반박 검토 — 서버 단일 암·복호화 경로

- 일자: 2026-11-29 / 검토: reviewer(독립 판정)
- 대상: 커밋 전 SE-06 변경 전부(code/TASK-SE-06.md 표의 파일, 영역 밖 포함)
- 기준: plan/tasks.md SE-06 행, D-060(③ 단일 경로·로그 위생, K7), D-057 서버판(1A, 2B 기본 off)
- 전제(Master 결정, 검토 대상 아님): done_when ① assert_dek_owner 분기 제거는 SE-20으로 넘김 / 옛 데이터는 409로 거부하고 재입력 / 계좌·당사자 API는 범위 밖

## 판정: 조건부 PASS

커밋 전 조건(C1~C2)을 채우면 PASS로 본다. AAD v2(H1)는 이번 커밋을 막지 않지만 운영 오픈 전에 반드시 해야 한다.

| # | 조건 | 비고 |
|---|---|---|
| C1 | `pnpm verify`가 통과할 것 | 지금 실패(아래 실행 결과). 원인은 SE-06 밖의 동시 변경(infra/compose)이다 |
| C2 | M1을 고칠 것: `openField`·`TenantKeyring`을 공개 면에서 빼거나 lint로 막는다 | 작은 수정 |

## 실행 결과

- `pnpm verify`: **exit 1**. Test Files 1 failed / 190 passed / 5 skipped, Tests 1 failed / 2404 passed.
  - 실패: `tooling/compose/compose.test.mjs` "compose env 키는 앱이 읽는 이름이다". unknown = `jobs.BZ_KEK_PROVIDER`, `jobs.BZ_KEK_LOCAL_KEY_FILE`.
  - 원인: 검토를 시작할 때 git status에 없던 `infra/compose/{compose.yml,compose.staging.yml,.env.example}`·`infra/staging/deploy.sh`·`infra/runbooks/staging-deploy.md`가 이후에 수정됐다(다른 워커가 동시에 작업한 것으로 추정). 이 변경이 jobs 서비스에 KEK env를 주는데, jobs 소스는 그 값을 읽지 않는다. bootstrap은 ref 버전 행만 넣고 KEK를 쓰지 않는다. compose 주석 "bootstrap 이 tenant_kek 행을 만든다(KEK 로 래핑)"도 사실과 다르다. 해결: jobs에서 KEK env를 빼거나, jobs가 실제로 KEK를 쓰도록 바꾼다(앞쪽 추천).
  - coder 메모의 "verify exit 0"은 infra 변경 전 상태 기준으로 보인다. SE-06 코드만 놓고 보면 실패한 것은 없다.
- `pnpm --filter @bozone/api build`: 성공.
- 실 PG·스테이징 실점검: 미검증.

## 점검 항목별 결과

### 1. 단일 경로·lint
- grep 결과 서버에서 평문 봉투를 여는 코드는 `modules/sensitive/{envelope,service}.ts`에만 있다. node:crypto `createDecipheriv`는 그 밖에 `auth/key-provider.ts`(TOTP 비밀)와 `adapters/kms/local.ts`(KEK)에서 쓰는데, 둘 다 민감 필드를 여는 경로가 아니다. back에 crypto-core 동적 import·require는 없다.
- **M1(Major)** `back/api/src/modules/sensitive/index.ts:23-24`: 공개 면이 `openField`·`TenantKeyring`·`KeyringError`를 re-export한다. 그래서 다른 모듈이 `import { openField } from '../sensitive'`로 K7 게이트와 `sensitive_full_view` 감사를 거치지 않고 평문을 만들 수 있다. 지금은 쓰는 곳이 없지만, 단일 경로(D-060 ③)는 관례에만 기대고 있고 lint가 막지 않는다. `r9-decrypt-field`는 `@bozone/crypto-core`의 `decryptField` 이름만 본다. 개선: 공개 면에서는 `sealField`·`sealClaimValues`·`closeSensitive`만 내보낸다. keyring 테스트는 `./keyring.js`를 직접 import하고, lint 예외는 test 경로로 한정한다. 아니면 r9 규칙에 `../sensitive`의 `openField`·`TenantKeyring` 이름을 추가한다.
- **m1(Minor)** `tooling/eslint/rules/crypto-names.mjs`: `ImportExpression`(동적 import)을 보지 않는다. 그리고 `createFieldCrypto(...).decryptField(...)`처럼 메서드로 부르는 것도 잡지 못한다. 실제로 `front/web/src/features/claims/{openFile.ts,pdf/flow.ts}`가 decryptField를 쓰는데, 허용 목록에 없는데도 통과한다. 메모의 "decryptField = sensitive + 옛 경로 허용 목록만"은 이름 import에만 맞는 말이다. 개선: ImportExpression의 source가 crypto-core이면 보고한다. 문서는 "이름 import 한정"으로 고친다. front 메서드 경로는 SE-17에서 없어지므로 기록만 해 둔다.

### 2. AAD(봉투 fmt v1에 엔티티 id가 없음)
- **H1(High, 운영 오픈 전 필수)** `envelope.ts:17-18`의 AAD = `"bz1"|tenant|dek|field_type`.
  - 공격은 성립한다. DB 쓰기 권한이 있으면(DBA·내부자, bz_app SQL 주입, 복원 조작) 같은 테넌트·같은 field type 안에서 A 고객의 `rrn_enc`를 B 고객 행에 복사할 수 있고 GCM 검증도 통과한다. 그 결과는 세 가지다. ① 기밀성: B를 맡은 다른 설계사(같은 테넌트의 정당한 계정)가 K7을 정상으로 통과해 A의 주민번호·진료 메모 평문을 본다. 소유자 검사(`ownerUserId === sub`)는 행 단위라 이 경우를 막지 못한다. ② 무결성: 잘못된 주민번호·계좌가 청구 PDF나 보험사 전송에 들어간다. ③ 감사가 엉뚱한 대상을 가리킨다: `sensitive_full_view`가 실제로 본 A가 아니라 B로 남는다. 서버 KEK가 없어도 되는 공격이라 "DB만 유출된" 위협 모델 안에 들어간다.
  - 부분 완화: 청구 `values_enc`는 0023 commitment 트리거가 서명을 무효로 만든다(서명된 청구일 때만). field_type이 묶여 있어 다른 항목(rrn↔medical_note)으로 바꿔치기할 수는 없다.
  - 막는 방법(추천 순):
    1. fmt v2: AAD에 `entity_kind(1)|row_id(16)`를 더한다. 지금은 서버만 쓰고 스테이징은 SE-21에서 초기화하므로, 실데이터가 쌓이기 전에 하면 재암호화가 필요 없다. 바꿀 곳은 crypto-core 헤더 검사(fmt 2 허용), schema §1-1, DB 헤더 CHECK, envelope.ts.
    2. 행 id만 AAD에 넣고 fmt는 v1을 유지하는 방법도 있다. 다만 옛 v1 봉투와 구분이 안 돼 전환기가 섞인다. 추천하지 않는다.
    3. 서버 측 무결성 컬럼(HMAC(row_id‖ct))은 열이 하나 더 늘고 키도 하나 더 필요하다. 1보다 나을 게 없다.
  - 시한: 운영 오픈 게이트(SE-22) 전에는 반드시 한다. 실제로는 SE-17(front 평문 전환) 전, 늦어도 첫 실데이터 입력 전을 권고한다. 이번 커밋을 막는 사안은 아니다. Master가 새 TASK(예: SE-06b)로 등록하고 tasks SE-22 done_when에 넣어야 한다. 이 사안은 D-060 ②("기존 봉투 그대로")와 부딪히므로 architect 결정(D-060 보강)이 필요하다.
- 곁가지: 고객 `rrn_front6`·`rrn_back1`(평문 열)과 `rrn_enc`는 암호적으로 묶여 있지 않다. 그래서 바꿔치기하면 마스킹 보기와 전체값이 서로 다르게 나온다. v2가 들어오면 함께 해결된다.

### 3. K7 게이트
- 순서(`service.ts:76-92`)는 역할 → 담당 본인 → 세션 → TOTP 5분이다. assistant(권한 없음), admin(민감 권한 빠짐, matrix.ts:55-56), 남의 고객을 연 owner, 다른 담당자는 `ownerUserId !== a.sub`에서 403으로 막힌다. 테스트(sensitive-server 132·145·113행)도 이 경우를 확인한다. 우회 경로는 찾지 못했다.
- **m2(Minor)** 세션 조회(`service.ts:84-85`)는 `absolute_expires_at > now()`를 보지 않는다(0031의 다른 함수는 본다). 그리고 `a.dev`와 `device_key_id`가 같은지도 비교하지 않는다. 토큰이 서명돼 있어 실제 위험은 낮다. 조건에 두 가지를 더하라고 권고한다.
- 감사: 전체값 요청은 봉투를 열기 전에 bz_crypto 트랜잭션 안에서 `sensitive_full_view`를 남긴다. 그래서 복호화가 실패해도 감사가 남는다(안전한 쪽으로 실패). meta에는 항목 이름만 있다. 청구 full에서 행이 없으면 감사하지 않는데, 평문이 나가지 않으므로 문제없다. 누락은 없다.
- 소유자의 청구 마스킹 보기는 서버가 평문을 풀어 마스킹한 뒤 감사 없이 응답한다. 평문이 밖으로 나가지 않으므로 허용한다.

### 4. 마스킹·누출
- 목록·상세 청구 응답에는 비민감 `values`만 있다(checkValues가 나눔). 오류는 `key:code`만, mapDbError는 code만 싣는다. 테스트가 zod·invalid_rrn·rrn_storage_disabled·청구 검증 오류의 응답과 로그에 평문이 없는지 확인한다. `cache-control: no-store`가 있고, front 캐시 목록에도 두 엔드포인트가 추가됐다.
- **m3(Minor)** `service.ts:113-120` `maskValue`는 숫자 8자리 이상이면 끝 4자리를 보여 준다. 청구 템플릿에 주민번호 13자리 필드가 있으면 뒷자리 일부(4자리)가 마스킹 보기(소유자)에 드러난다. 국내 관행상 주민번호는 뒤 6자리를 가린다. 개선: 템플릿 필드 종류(rrn·계좌)에 맞춰 마스킹하거나, 13자리이면 앞6-뒤1 형식으로 보여 준다.

### 5. 2B 플래그·1A
- 2B: `customer_rrn_storage`는 0005에서 기본값 false이고, 트리거가 `rrn_enc` NOT NULL 쓰기를 거부한다. 서버 경로도 같은 UPDATE를 쓰므로 막힌다(테스트로 확인, 409 `rrn_storage_disabled`). 다만 실패해도 sealField가 먼저 돌아 테넌트 DEK 행이 생길 수 있다. 무해하다.
- 1A(HMAC 색인 중복 확인)는 구현하지 않았다. `customer_rrn_set`·`customer_rrn_dedup`·동의 트리거·DEFINER 단일 쓰기(D-057 ②③④⑤)는 SE-11(0034) 몫이다. tasks 표와 맞다.
- **m4(Minor·기록)** SE-11 전까지는 서버 경로가 bz_app UPDATE로 `rrn_enc`를 직접 쓰고 `unique_id` 동의 검사가 없다. 플래그가 off라 지금은 막혀 있다. SE-11 전에 스테이징에서 플래그를 켜지 말 것을 런북에 적으라고 권고한다.

### 6. bootstrap·KEK 필수·기존 배포
- prod-like에서 `BZ_KEK_PROVIDER`가 필수가 되면서 KEK 설정이 없는 스테이징 api는 기동하지 않는다. 이 동작 변화는 의도한 것이다.
- 스테이징에 필요한 것:
  1. api env `BZ_KEK_PROVIDER=local`, `BZ_KEK_LOCAL_KEY_FILE=/run/secrets/kek_local_key`
  2. 비밀 파일 `kek_local_key`(32B base64url, DB 백업과 다른 곳)
  3. 배포 뒤 jobs `bootstrap`을 한 번 실행해 tenant_kek 버전 행 생성
  4. SE-21 초기화 먼저
  5. 운영은 `aws-kms` + `BZ_KMS_KEY_ID`·자격(파일)
- 동시 진행 중인 infra 변경이 1·2는 반영했지만, jobs에 KEK env를 잘못 넣어 C1이 실패한다.
- **m5(Minor)** `bootstrap.ts`는 tenant_kek id를 `max(id)+1`로 정한다. 나중에 운영자가 TOTP 회전으로 `BZ_TOTP_KMS_VERSION=2`를 주면 id가 겹쳐 BootstrapError가 난다. dev PGlite는 id 2를 고정해서 쓴다. `kms_key_arn 'kek'`는 실제 KMS 키를 기록하지 않는다. 개선: tenant_kek id 대역을 따로 두거나 env로 지정하고, arn에는 `BZ_KMS_KEY_ID`를 넣는다. 지금 배포를 막지는 않는다.

## 좋은 점
- 키 대여를 업무 트랜잭션 밖으로 분리했다(PGlite 교착 방지). 테넌트 불일치는 403, 옛 봉투는 409로 정리했다. 평문과 암호문을 섞으면 400으로 막는다. 테스트 10건이 응답·로그·DB 열 기준으로 평문이 없는지 확인한다.

## 마무리 주석
조건부 판정이라 코드에 주석을 달지 않았다.
