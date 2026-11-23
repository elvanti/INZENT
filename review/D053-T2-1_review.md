# D-053 T2-1 반박 검토 — 청구 민감 템플릿 필드 `values_enc`(FN-058) · G1

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용) / 2026-11-23
- 대상: main 작업 트리의 미커밋 변경 전부(`.claude/worktrees/` 제외). 목록은 `code/D053-T2-1.md` — 0022, `back/db/test/m9-claim-values.test.ts`, `back/api/src/modules/{claims/routes.ts,sensitive/index.ts}`, `back/api/test/{claims-sensitive.test.ts,support.ts}`, openapi·generated·docs/api, `front/web/src/features/claims/**`(flows·api·ClaimEdit·ClaimForm·model/sensitiveValues), `front/web/src/platform/api/sensitive.ts`, front 테스트, 숫자 갱신 3건(docs-api-check 92→93, auth-security-org-sign:85 87→88, docs/erd 트리거 3→4)
- 기준: D-015, D-024, D-053(T2-1 행, G1~G5), 0007(values_enc·assert_dek_owner·signature_guard·signature_immutable·claim_after_status), 0015(sigreq_submit), 0017(유예 거부), 0018(파기 경로), 0020, AGENTS §8, scope-draft §5-4 (d)
- 전제: `review/D053-T1-4_crypto-review.md` H1(미해결)의 재검토 PASS 전에는 T2-1을 머지하지 않는다. 이 판정은 그 전제를 바꾸지 않는다.

## 판정: **PASS(조건부)** — 차단(High) 0, Medium 2, Low 5, Info 5

조건:
1. T1-4 H1 재검토 PASS(기존 전제).
2. M1(서명 삽입과 민감 값 변경의 경합)은 **머지 전 반영을 권장**한다. 0022는 아직 적용 전인 새 파일이라 고쳐도 G2에 걸리지 않는다. 고치는 범위는 한 줄이고, 그 줄만 국소 재확인하면 된다.

평문 누출 경로는 없다. commitment 위조·다른 테넌트 사용 경로도 없다. 0007 보장은 약화되지 않았다. 다만 0022가 새로 세운 불변식("살아 있는 서명의 commitment = 현재 values_enc의 sha256")이 동시 실행에서 깨질 수 있다(M1).

## 실행 검증

| 항목 | 결과 |
|---|---|
| `npx vitest run back/db back/api front/web --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2` | **103파일 중 99 통과, 4 skip / 938건 중 925 통과, 13 skip, EXIT 0**(982초) |
| 관련 파일 우선 실행(m9-claim-values, claims-sensitive api·front, claims, characterize 전체, auth-security-org-sign, docs-api-check) | 18파일 162건 통과 |
| `pnpm --filter @bozone/{api,web,db} typecheck` | 통과 |
| `pnpm --filter @bozone/web build` | 통과(PWA generateSW) |
| eslint(변경 ts·tsx·mjs) / prettier --check(변경 파일, sql 제외) | 통과 |
| G4: `back/api/test/openapi.test.ts`(스냅샷 일치) | 5건 통과. openapi.json은 실행 전후 같다 |
| G4: codegen을 스크래치로 다시 생성해 커밋본과 비교 | 서식(공백·줄바꿈)을 정규화하면 **같다** |
| characterize | `back/api/test/characterize/**` diff 0 |
| 스크래치 재현(PGlite, 임시 vitest 3건, 끝난 뒤 삭제) | R1 draft 복귀와 values_enc 변경을 같은 UPDATE로 → 오류 없이 무효 / R2 A→B→A → 무효(보수적) / R3 비대면 sigreq_submit → commitment = sha256(당시 values_enc) |
| 프로세스 | 이 검토가 띄운 서버·브라우저는 없다(vitest 단발 실행과 build만, 종료를 확인했다). 남아 있는 vitest(7704~7795, 14769 등)는 `.claude/worktrees/agent-ab636ed9…` 소속 다른 워커 것이라 건드리지 않았다 |
| 확인하지 못한 것 | 실 PG 동시성(로컬 금지) → M1은 PG 잠금 규칙으로 판정했다. 헤드리스 E2E는 생략했다(coder 실행 기록이 있고, 이번 지적은 DB·API 수준이다) |

## 안건별 판정

### ① 0022 `signature_guard` 교체 · commitment 자동 채움 · 오용
- **본문 diff(0007:457-474 대 0022:12-29)**: 바뀐 것은 세 가지뿐이다. `DECLARE v bytea`, SELECT에 `values_enc` 추가, `IF NEW.commitment_sha256 IS NULL THEN NEW.commitment_sha256 := sha256(v)`. 상태 검사·이미지 소유 검사·획 `assert_dek_owner`·`invalidated_at` 삽입 금지·UPDATE/DELETE 거부는 그대로다. `SECURITY DEFINER`, `search_path = pg_catalog, pg_temp`, 소유자 bz_owner(끝의 DO 블록)도 같다. 0008~0021에는 이 함수를 다시 정의한 곳이 없다(grep). → **약화 없음**
- **클라이언트 위조 차단**: bz_app의 signature INSERT 열 GRANT에 `commitment_sha256`이 없다(0007:654-656 INSERT 열 목록). DB 테스트가 42501을 고정한다. 비대면 경로(0015 `sigreq_submit`:126)는 이 열을 넘기지 않으므로 항상 자동 채움이다. 스크래치 R3에서 확인했다: awaiting_signature 청구에 고객 제출 → commitment = sha256(당시 values_enc).
- **다른 테넌트·남의 청구 values_enc로 계산하는 오용**: commitment는 `NEW.claim_id`가 가리키는 청구 한 행에서만 계산한다. signature는 `(tenant_id, claim_id)` 복합 FK(0007:221 signature 정의)와 tenant_isolation WITH CHECK를 갖는다. 대면 삽입은 `in_person_ins`(owner_writable)를 통과해야 한다. 그래서 다른 테넌트나 쓸 수 없는 청구를 가리킬 수 없다. bz_app은 SELECT로 `commitment_sha256` = sha256(암호문)을 볼 수 있다. 그러나 이 값은 무작위 IV 암호문의 해시이므로 평문 정보가 없다(Info-1).
- **비대면 미리보기 불일치 가능성**: 없다. 링크를 발급하면 청구가 awaiting_signature로 바뀌고(signing/routes.ts:100) 0007 내용 잠금이 걸린다. 따라서 링크가 열려 있는 동안에는 values_enc가 바뀌지 않는다. draft로 되돌리면 링크가 회수된다(0007 claim_after_status).

### ② `claim_after_values_enc` — 누락 경로 · 경합
| 경로 | 결과 | 근거 |
|---|---|---|
| 같은 암호문 재제출 | 유지(올바름). 내용이 같다 | `WHEN IS DISTINCT FROM`, DB 테스트 |
| 값 → NULL, NULL → 값 | 무효. `sha256(NULL)=NULL`과 `IS DISTINCT FROM` | DB 테스트 |
| revertToDraft와 값 변경을 같은 UPDATE로 | 오류 없이 무효. AFTER 트리거 2개가 이름순으로 실행된다 | 스크래치 R1 |
| 한 트랜잭션에서 A→B→A | 무효(보수적이라 허용) | 스크래치 R2 |
| 재청구 | values_enc를 복사하지 않는다. 서명은 청구 단위라 영향 없음 | claims/routes.ts reclaim INSERT 열 목록 |
| 파기(0018) | 먼저 서명 무효 → draft → `values_enc = NULL`. 새 트리거가 다시 실행돼도 살아 있는 서명이 없어 무해하다 | 0018:223-229, m9-shred 통과 |
| bz_crypto·bz_jobs | values_enc UPDATE GRANT 없음(0007:618, status만). status만 바꾸므로 `UPDATE OF values_enc` 대상 밖 | — |
| BEFORE 트리거가 NEW.values_enc를 바꾸는 경우 | 그런 트리거가 없다(`UPDATE OF`는 SET 목록 기준이라 생기면 누락된다). Info-5 | grep |
| **서명 삽입과 값 변경의 동시 실행** | **불변식이 깨질 수 있다 → M1** | 아래 |

### ③ API — valuesEnc 봉투 검사
- `checkEnvelope`(sensitive/index.ts:39-52)는 crypto-core 헤더 형식·알고리즘, 항목 종류=5(claim_values), dataKey가 있으면 DEK id 일치를 검사한다. 고객 rrn_enc 같은 다른 종류 암호문은 400으로 막힌다. DEK 소유자·테넌트·active·유예는 DB가 강제한다(0007:264-266·311-313 → 0017). 테스트: 남의·다른 테넌트 DEK 409, 유예 423, 남의 기기 래핑 409.
- **AAD에 청구 id가 없다**: AAD = `"bz1"|tenant|dek|field_type`(crypto-core envelope.ts:3). 그래서 같은 소유자의 다른 청구 암호문을 그대로 옮겨 넣으면(cut-and-paste) 통과하고 복호화도 된다. 공격자는 bz_app 쓰기 권한과 그 암호문이 필요하다. bz_app은 values_enc를 읽을 수 없다. 읽기 API는 소유자 본인에게만 열리고, 소유자는 자기 값이므로 이득이 없다. 남는 것은 DB 쓰기 권한을 가진 악성 서버·운영자의 무결성 위협(같은 소유자 청구끼리 값 바꿔치기)이다. 이것은 D-024 봉투 설계 전반의 한계이고 T2-1 회귀가 아니다(Info-2).
- **평문이 values로 새는 경로**: `checkValues`가 민감 키를 400으로 거부하고 오류 문구에는 키 이름만 넣는다(routes.ts:194-200). `invalid_values` 문구도 `key:code`뿐이다. API 테스트는 preHandler 본문·trace 로그·감사에서 평문 0을 확인한다. → 누출 없음
- **오류 매핑 오라클**: 읽기는 dev(403) → 권한 → MFA(403) → 존재 여부(404) 순서다. 없음·삭제·남의 것·다른 테넌트가 모두 같은 404라 존재를 구별할 수 없다. 쓰기의 423은 대리 작성 assistant에게 담당 planner가 분실 유예 중임을 알려 준다. 이는 기존 고객 민감 쓰기와 같다(Info).

### ④ GET `/claims/:id/sensitive-values`
- dev 필수, `claim.read`, MFA 5분, bz_crypto(`owner_only_crypto` 0007:525 → 소유자 본인만), 래핑본은 RLS `own_device_wrap`(0003:247)이 이 세션 기기 것만 준다. SQL에 기기 조건이 없어도 RLS가 강제한다. `deviceId`는 db.crypto 컨텍스트로 넘긴다. 감사 `sensitive_fetch`는 같은 트랜잭션에 기록된다. `no-store`, front `keepUnusedDataFor:0`(SENSITIVE_ENDPOINTS).
- assistant·조직 owner·다른 planner는 404다. 테스트는 다른 planner·다른 테넌트·기기 없는 owner를 다룬다. N25(B)·D-024(소유자 기기에서만 복호화)와 맞는다. assistant는 기존 청구의 민감 값을 열 수 없어 수정할 수도 없다. 그런데 `valuesEnc:null`로 지우는 것과 덮어쓰기는 할 수 있다(Low-3).

### ⑤ front
- **G5**: 평문은 ClaimEdit의 `values` 상태에만 있다. 요청은 `track:false`이고, 응답(ClaimOut)에는 민감 값이 없다. sensitive-values 응답은 암호문과 래핑본뿐이고 keepUnusedDataFor 0이다. claims feature에는 localStorage·sessionStorage·IndexedDB·console 사용이 없다(grep). 테스트는 `api.mutations = []`와 store 직렬화에 평문이 없음을 확인한다. → 통과
- **변경하지 않은 값의 재전송 방지**: `sensitiveChange`는 key를 정렬한 JSON으로 비교한다. 빈 값은 `setFieldValue`가 key를 지워서(formState.ts:8-9) `''`와 '없음'이 같게 처리된다. 숫자는 Number로 바꾼다. 원본도 템플릿 민감 키만으로 걸러 같은 기준으로 비교한다(sensitiveValuesOf와 decode가 같은 필터). 잠긴 상태(열지 않음)에서는 보내지 않는다. 다시 받아도 열어 둔 값은 보존한다(ClaimEdit.tsx:79). → 불필요한 무효화 방지와 실제 변경 반영 모두 맞다. 경계: multi_select 순서만 바꿔도 변경으로 본다. 지금 민감 필드는 text·textarea뿐이라 해당 없다(Info). 최신 템플릿에 없는 key는 decode에서 버리므로, 바꾸면 그 key가 사라진다. ClaimEdit가 청구의 template_id 대신 최신 템플릿을 쓰는 기존 동작에서 비롯된다(Low-5).
- `updateClaim`이 `Signature` 태그를 무효화하므로 서명 무효가 화면에 반영된다.

### ⑥ 결정 안건 — "draft에서 서명 후 비민감 값만 바꾸면 서명 유지"
**권고: 무효로 바꾼다**(별도 TASK와 결정 기록, 0023 G1. T2-1 머지는 막지 않는다. T2-4 PDF와 오픈 전에 반영).
- 근거: 서명은 "서명할 때 보여 준 내용"에 대한 동의 증거다(preview_sha256). 사고일·보험금 관련 값·피보험자명·수령 계좌·통지 수신처 같은 비민감 값이 서명 뒤에 바뀌어도 서명이 살아 있으면, 생성되는 PDF는 서명자가 본 문서와 다른데 서명은 유효로 남는다. 분쟁 때 "다른 내용에 서명했다"를 반박할 증거가 없다. 위변조 탐지라는 서명 목적과도 충돌한다. 민감 값만 commitment로 묶고 비민감 값은 묶지 않는 비대칭은 근거가 약하다. 대외적으로 설명하기도 어렵다.
- 구현 제안: 0007 내용 잠금과 같은 열 목록(line, template_id, sign_mode, insured_customer_id, insured_name, accident_type, accident_date, values, values_enc, payment_type, bank_code, account_enc, notice_recipient. memo 제외)이 바뀌면 살아 있는 서명을 모두 무효로 하는 AFTER 트리거를 둔다. claim_party·claim_target 변경(assert_claim_draft 경로)에도 같은 규칙을 적용한다. 0022 트리거를 이것으로 흡수하면 commitment는 증거 기록용으로만 남는다. front는 서명이 있는 청구를 저장하기 전에 "서명 N건이 무효가 됩니다"라고 확인한다.
- 법적 허용 범위(마스킹 미리보기와 전송 문서의 차이)는 기존 [법률·보안 검토] 항목과 같이 묶는다.

### ⑦ 재청구가 민감 값을 복사하지 않는 것의 영향
- 지금 front에는 재청구 UI가 없다(`reclaimClaim`은 generated에만 있다). 그래서 당장의 사용자 영향은 없다. UI가 생기면 민감 필드가 모두 선택 항목이라 **진단명·진료 내용이 빠진 재청구가 검증 오류 없이 나갈 수 있다**(Low-4).
- code 문서의 "복사하려면 DEFINER 함수(새 마이그레이션)가 필요"는 사실과 다르다. 원 청구와 재청구는 같은 소유자다(owner_scope_ins 0007:515-520). 그래서 브라우저가 step-up 후 원 청구를 GET sensitive-values → 복호화 → 새 DEK로 재암호화 → 재청구 PATCH `valuesEnc`로 처리하면 기존 API만으로 된다. 재청구 UI TASK의 요건으로 넘길 것을 권한다(복사하거나, 최소한 "민감 항목은 복사되지 않았습니다" 안내).

### ⑧ 테스트 무결성
- `back/api/test/characterize/**`: diff 0, untracked 0. 기존 단언 변경은 숫자 드리프트 상수 2개(주석이 "늘면 갱신"이라고 적은 곳)뿐이다. 약화는 없다. ERD 생성물은 트리거 수만 바뀌었다. eslint·boundaries allowlist 변경 0(tooling/eslint diff 없음).
- front 테스트 파일 한정 `asyncUtilTimeout 15s`·`testTimeout 60s`는 enroll-flow와 같은 조치이고 단언은 그대로다.

## 지적

### Medium
**M1. 서명 삽입과 민감 값 변경이 동시에 실행되면 옛 암호문에 묶인 서명이 살아남는다**(0022:15-16, 33-41. claim-files/routes.ts:296 → sensitive/index.ts:103)
- 원인: `signature_guard`의 `SELECT … FROM app.claim`은 잠금 없는 스냅샷 읽기다. signature INSERT의 FK 검사는 `FOR KEY SHARE`만 잡는다. values_enc UPDATE(`FOR NO KEY UPDATE`)와 충돌하지 않아 서로 기다리지 않는다.
- 순서 예(READ COMMITTED):
  1. T1이 PATCH로 values_enc를 A→B로 바꾼다(미커밋). AFTER 트리거가 살아 있는 서명을 찾지만 T2의 서명은 아직 보이지 않는다.
  2. T2가 대면 서명을 INSERT한다. guard가 커밋된 A를 읽어 commitment=sha256(A)를 넣는다.
  3. 둘 다 커밋된다. 결과: values_enc=B인데 commitment=sha256(A)인 서명이 살아 있다. 무효화는 다음 values_enc 변경 때까지 일어나지 않는다.
  - 반대 순서(T2 먼저 읽고 T1이 갱신)도 결과가 같다.
- 영향: T2-1 done_when "민감 값 변경 시 재서명"이 동시 실행에서 지켜지지 않는다. 이후 청구가 signed → 문서 생성으로 넘어가면 서명과 내용이 어긋난 채 진행된다. 두 기기·두 사람(planner 태블릿 서명 + assistant 수정)이면 현실적으로 생길 수 있다. 0007의 draft 복귀 무효화도 같은 구조의 경합을 갖고 있다(기존).
- 재현: 로컬 실 PG가 금지라 실행하지 못했다. PG 잠금 표(KEY SHARE와 NO KEY UPDATE는 호환)와 PL/pgSQL 문장 단위 스냅샷 규칙으로 판정했다. PGlite는 단일 연결이라 재현할 수 없다.
- 수정: 0022 `signature_guard`의 SELECT를 `… FROM app.claim WHERE id = NEW.claim_id FOR SHARE`로 바꾼다.
  - 이렇게 하면 서명 삽입은 진행 중인 values_enc·status UPDATE의 커밋을 기다린 뒤 최신 행으로 commitment와 상태를 판정한다.
  - 반대로 서명이 먼저 잠그면 UPDATE가 기다린다. 그 뒤 AFTER 트리거의 문장이 새 스냅샷에서 커밋된 서명을 보고 무효화한다.
  - bz_owner는 테이블 소유자이고 `internal_read`(SELECT)·`internal_customer_link`(UPDATE, 0015:16) 정책이 있어 RLS를 통과한다.
  - 0007의 status 경합도 함께 닫힌다.
  - 검증: `startTestApp({ pgUrl })`/BZ_PG_URL 실 PG 동시성 테스트 1건(db-postgres CI). 두 연결로 UPDATE 미커밋 → INSERT 대기 확인 → 커밋 후 commitment = 새 해시를 확인한다.

**M2. 민감 값 변경으로 서명이 무효가 된 사유가 기록되지 않는다**(0022:33-38, claims/routes.ts PATCH에 감사 없음)
- draft 복귀로 인한 무효화는 `claim_status_history`에 흔적이 남는다. values_enc 변경으로 인한 무효화는 `signature.invalidated_at`만 남는다. 청구 수정에는 감사도 없다(기존). 서명 증거를 보존한다는 취지(0007 "증거 보존")에 비춰 보면, 언제·누가·무엇 때문에 무효화했는지 추적할 수 없다.
- 수정: 트리거에서 `audit.append(…, 'signature_invalidated', 'claim', id, meta {reason:'values_enc_changed', count})`를 남기거나, PATCH 응답과 감사에 `invalidatedSignatures` 수를 넣는다. ⑥을 채택하면 같은 감사 한 곳으로 모은다.

### Low
- **L1**: 기존 청구에 민감 값을 **처음** 넣을 때도 "민감 항목 열기"(TOTP + 기기)가 필요하다(ClaimEdit.tsx:98, 230). N25(B)는 "미등록자도 저장 가능"이다. 그런데 TOTP 미등록자는 draft를 다시 열면 민감 값을 추가할 수 없다. 제안: getClaim에 비민감 메타 `hasSensitiveValues`를 넣고, false면 열지 않고 바로 입력하게 한다(original = {}).
- **L2**: assistant가 열기를 시도하면 bz_crypto 소유자 정책 때문에 404 "청구를 찾을 수 없습니다"가 뜬다. 원인을 알 수 없는 문구다. front에서 소유자가 아니면 버튼 대신 "담당 설계사 기기에서만 열 수 있습니다"를 보인다.
- **L3**: assistant(claim.write)는 담당 planner 청구의 민감 값을 열 수 없지만 `valuesEnc:null`로 지우거나 덮어쓸 수 있고, 그러면 서명도 무효가 된다. 설계상(대리 작성) 허용으로 보이지만 M2 감사가 없으면 추적할 수 없다. 최소한 감사에 actor를 남긴다.
- **L4**: 재청구 민감 값(⑦). 재청구 UI TASK의 요건으로 넘긴다.
- **L5**: ClaimEdit는 청구의 template_id가 아니라 최신 템플릿으로 민감 키를 거른다. 구버전 템플릿에만 있는 민감 key는 열 때 버려지고, 바꾸어 저장하면 사라진다. 지금 데이터는 pet v1 ⊂ v2라 해당 없다. 기존 동작에서 비롯된다.
- (테스트 품질) `claims-sensitive.test.ts`의 describe 사이에 공유 상태(version·claimId)가 있어 순서에 의존한다. 단독 실행(`-t`)하면 깨질 수 있다.

### Info
- **Info-1**: bz_app은 `commitment_sha256`(= 암호문 해시)을 읽는다. 평문 정보는 없다.
- **Info-2**: AAD에 레코드 id가 없어 같은 소유자·같은 항목 종류 안에서 암호문을 옮겨 넣을 수 있다. D-024 봉투 v1의 한계다. 다음 봉투 버전(bz2)에서 레코드 바인딩을 검토한다.
- **Info-3**: commitment는 values_enc만 덮는다. claim.account_enc와 claim_party.rrn_enc·id_card_enc를 쓰는 API가 생기면 같은 규칙이 필요하다. commitment에 공식 버전 표기가 없어 나중에 공식을 넓히면 옛 서명과 구별할 수 없다. ⑥처럼 "변경 시 무효" 트리거로 일반화하면 이 문제가 사라진다.
- **Info-4**: `IF NEW.commitment_sha256 IS NULL`은 앞으로 DEFINER가 값을 넘기면 그대로 믿는다. scope-draft §5-4 (d)의 비대면 commitment(미리보기 해시 + 암호문 해시)를 구현할 때 이 분기를 다시 검토해야 한다.
- **Info-5**: `AFTER UPDATE OF values_enc`는 SET 목록 기준이다. 나중에 BEFORE 트리거가 NEW.values_enc를 바꾸게 되면 무효화가 누락된다. 주석으로 남겨 두기를 권한다.
- 기타: coder가 남긴 `/api.pid`(내용 22560, 그 PID의 프로세스는 없음)가 루트에 있다. 읽기 전용 검토라 지우지 않았다. 수동으로 삭제해야 한다.

## 수정 요청 요약(Master → coder)
1. (M1, 머지 전 권장) 0022 `signature_guard` SELECT에 `FOR SHARE`를 추가하고, 실 PG 동시성 테스트 1건을 추가한다(db-postgres CI).
2. (M2) 민감 값 변경으로 인한 서명 무효화를 감사에 남긴다(사유·건수·actor).
3. (⑥ 결정) "draft 내용 변경 시 서명 무효"를 일반화하는 결정 기록 + 0023(G1) TASK를 만든다. T2-4·오픈 전.
4. (L1·L2) 기존 청구에 민감 값을 처음 입력할 때 열기를 요구하지 않는 경로, assistant 안내 문구.
5. (L4) 재청구 UI TASK 요건에 민감 값 브라우저 복사 또는 안내를 넣는다. code 문서의 "DEFINER 필요" 문장을 고친다.
