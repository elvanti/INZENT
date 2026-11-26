# TASK-SE-00 폐지 기능 선삭제 (D-060)

D-024 대체(서버 측 암호화)로 폐지된 기능을 먼저 지웠다. 마이그레이션 `0029`를 새로 만들었고 0000~0028은 수정하지 않았다.

## 삭제한 것 (코드 기준)
- DB `back/db/migrations/0029_m9_se00_remove_retired_key_features.sql`(신규, 접두 m9는 m0-m1 순서 테스트가 요구)
  - 함수: `key_loss_request·declare·cancel·cancel_by_token·cancel_for`, `key_shred_due·begin·batch·finish·objects·object_purged`, `file_slot_live`, `dek_unrecoverable`, `sensitive_reentry_check`, `device_enroll_skip_unrecoverable·report_unopenable·witness_items·witness_rewrap`
  - 표: `sensitive_reentry`, `key_loss_token`, `data_key_unrecoverable`
  - 정책 `internal_key_shred*` 9개(data_key·customer·customer_bank_account×2·claim_party×2·file_object, sensitive_reentry×2는 표와 함께), 인덱스 `file_unpurged_dek`
  - 되돌림: `signature_immutable`(0007판), `device_enroll_progress·missing·activate`(0017판)
  - 유지: 감사 코드, `device_first_setup`(0018판, 2차 SE-20), `key_generation` 상태값·래핑·세대·enrollment(2차)
- api: `modules/key-loss/**`, `app.ts` 등록, `rate-limit.ts`(keyLossRequestPerUser·keyLossLinkPerIp), `audit.ts` 타입 4개(device_witness_rewrap·key_loss_declare·key_loss_cancel·reentry_resolved), `devices/enrollment.ts`(5-1~5-4 skip·증인 라우트 4개, witnessChallenge·WITNESS_CHALLENGE_FIELD_TYPE, witness·already_rewrapped 오류 매핑), `sensitive/index.ts`(재입력 닫기·`GET /sensitive-reentries`), claim-files·customer-records·consents·claims 라우트의 재입력 닫기 호출
- jobs: `tasks/key-shred.ts`, `cli.ts`의 `key:shred`·저장소 import, README 절, test/key-shred.test.ts, cli.test.ts의 key:shred 가드 테스트는 `outbox:dispatch`로 옮김(저장소 단정 삭제)
- compose: `infra/compose/compose.yml`·`compose.staging.yml`의 `key-shred` 서비스, `tooling/compose/compose.test.mjs` 기대값
- front: `features/key-loss/**`, 페이지 4개(KeyLoss·KeyLossLink·DeviceWitness), 라우트 5개(`/key-loss/declare·cancel`, `/security/key-loss`, `/security/devices/witness`), `EnrollWitnessView`, `devices/flows.ts`의 skip·증인 흐름, `platform/keystore/enroll`의 증인 도우미, ReentryNotice·재입력 배지·다시 올리기 UI(CustomerDetail·ClaimDetail·ClaimEdit·RecordPanels), `Reentry` 태그, SecurityPanel 분실 링크
  - `operationError`(key-loss 소속이던 공용 함수)는 `platform/api/operationError.ts`로 옮김(문자열만 반환, keys_loss_pending 링크 제거)
  - `EnrollApproveView`의 열 수 없는 키: 건너뛰기 대신 "활성화 불가 + 등록 취소" 안내만(SE-16에서 승인 화면 재작성)
- 생성물: `back/api/openapi.json`, `front/web/src/platform/api/generated.ts` 재생성(operationId 109→99)
- 문서: `docs/api/key-loss.md` 삭제, `devices.md`·`sensitive.md`·`README.md`·`consents.md`·`claims.md`·`policies.md`·`delivery.md` 정리, `docs/erd/*`(`pnpm erd:write`), `tooling/erd/groups.json`
- 테스트 삭제: api `device-enroll-skip·device-enroll-witness-rewrap·key-loss·sensitive-reentry`, db `m9-shred·m9-enroll-skip·m9-enroll-witness-rewrap`, front `features/key-loss/*`. 일부 수정: m9-enroll(분실·재입력 describe 제거, 0029 객체 없음 확인 추가), fixtures-m9(재입력 시드 제거), claims-sensitive·delivery·devices-first-session, devices-panel·enroll-flow, sensitive-cache-coverage, auth-security-org-sign(URL 수 104→94), docs-api(109→99)

## 남긴 것·미결
- `packages/shared` rbac의 `key.loss_declare` 권한과 테스트: 협업자 영역이라 지우지 않음(후속 결정 필요).
- 0029 사전 검사: `key_generation`에 loss_pending·shredding 행이 있으면 적용 중단. 스테이징 DB 확인은 Master.
- `keys_loss_pending`(423) 매핑(`api/src/keys.ts`·`errors.ts`)과 `key_generation` 상태 `loss_pending·shredding`: `assert_dek_owner`·세대 상태가 SE-20 대상이라 유지.
- jobs `object-store.ts`·`s3-object-store.ts`·`config.loadObjectStore`와 각 테스트: key:shred 전용이었으나 SE-13(테넌트 해지 파기)에서 재사용 가능해 유지(주석에 key:shred 언급 남음).
- `file_slot_live`는 재입력 외 용도가 없어(api 사용처가 재입력 닫기뿐) 삭제.
- `docs/spec/*`, `docs/architecture/infra.html`(미추적, 타인 작업), `plan/`의 key-shred 언급은 건드리지 않음.
- 감사 코드 `key_loss_*`·`key_shred`·`device_rewrap_skip`·`device_witness_rewrap`은 DB에 이력 보존(신규 기록 없음).
