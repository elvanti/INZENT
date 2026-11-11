# TASK-019 구현 메모: packages/shared 골격

## 변경 파일
- `packages/shared/{package.json,tsconfig.json}`, `src/{roles,codes,schemas,index}.ts`, `src/ports/{delivery,object-store,mailer,key-provider}.ts`, `src/fakes/index.ts`, `test/shared.test.ts`
- `pnpm-lock.yaml`(zod 4.6.7 추가만, +11행)
- 루트 설정(eslint/vitest/tsconfig.base/package.json)은 변경 없음: 기존 glob(`packages/*`)이 그대로 포함한다.

## 결정
- 의존성은 `zod` 4.6.7 하나(정확 고정). Node 전용 API 없음, DOM lib 없이 타입 검사 통과(스트림·WebCrypto 미사용).
- `build` 스크립트 없음(noEmit 패키지, design-tokens 관례와 동일). done_when의 "build"는 typecheck로 충족.
- 벤더 SDK import 0건, 내부 패키지 import 0건(R2).

## export 와 근거
- roles: TENANT_ROLES(schema §3-0), PLATFORM_ROLES(scope-draft S02 [제안]), PERMISSIONS(`claim.send` 하나, extensibility §1)
- codes: schema §3-0 enum(claim/target/fax/sigreq status, party_role, file_purpose, usage_kind), §6 영문 키 코드(customer_type, guardian_mode, accident_type_v2, payment_type), extensibility §5-1(DELIVERY_CHANNELS, PLAINTEXT_RECIPIENTS)
- schemas: 위 코드의 z.enum, deliveryCapabilitiesSchema(§5-1)
- ports: DeliveryPort(§5-1), ObjectStore(§5), Mailer(stack §6), KeyProvider(stack §6 KMS·N38: 용도 `totp_secret`·`backup_symmetric`만)
- fakes: FakeDeliveryPort, FakeObjectStore, FakeMailer(호출 기록). KeyProvider Fake는 WebCrypto 타입(DOM lib)이 필요해 범위에서 제외.

## 문서에 근거가 없어 최소형으로 둔 것(지어낸 필드 아님, 확정 필요)
- DeliveryTarget `{address}`, DocumentHandle `{claimDocumentId}`, HandOffResult `{ref}`, DeliveryStatusResult `{status: target_status}`: §5-1은 이름만 있고 필드 없음.
- ObjectStore 메서드(put/get/delete/exists, Uint8Array): 메서드 집합 문서 없음. 스트리밍 업로드(stack §4-2) 미반영.
- Mailer `{to,subject,text}`: 필드 문서 없음. 메일 벤더 미결.

## 넣지 않은 미결·미정 항목
- 역할별 권한 매트릭스와 `claim.send` 외 권한 이름(role_permission 시드, TASK-013). 권한 이름 목록 문서 없음.
- access JWT 클레임 타입(`sub,sid,tid,dev,mfa_at,amr`의 타입·amr 값 미정), TTL.
- audit action_code 목록(schema §3-9, 이력 보존 코드 포함이라 TASK-013에서), claim 전이 표(DB 소유).
- 한글 관측 코드 목록(job_customer·job_claim·relation·bank 등): 영문 키 미정, bank는 [확인필요].
- N25(TOTP 필수 정책), N38(crypto-worker 위치, 어댑터 경로), N19(전달 채널 확정; DeliveryChannel 값은 §5-1 스케치 그대로), N35(문자·알림톡 벤더; MessagePort/FaxPort 미포함: tasks 범위 밖).

## TASK-019b (리뷰 권고 반영)
- tsconfig `lib: ["ES2022"]`로 DOM 타입 차단. package.json `sideEffects: false`.
- codes.ts·roles.ts export 전부 값 고정 테스트 추가(기대값은 schema §3-0·§6, extensibility §5-1, scope-draft S02 문서에서 옮김).
- Fake 분리: `@bozone/shared/fakes` 서브패스, index.ts 재export 제거. 테스트는 `../src/fakes/index.js` import.
- FakeDeliveryPort: §5-1 "getStatus?: automaticStatus=true 채널만"에 맞춰 automaticStatus=false 이면 getStatus 를 정의하지 않음(테스트 추가).
- 한계(미변경): cancel `before_handoff` 와 `reserved_only` 의 동작 차이는 §5-1 에 정의가 없어 Fake 가 구분하지 못함('none' 만 not_cancelable). 계약 확정 후 보강.
