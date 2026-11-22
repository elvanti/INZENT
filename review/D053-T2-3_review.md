# D053-T2-3 검수 — 보험사 팩스 접수 방식(0021)

- 일자: 2026-11-22 / 검수: code-reviewer(독립 판정) / 대상: 미커밋 diff(`code/D053-T2-3.md` 목록). T1-3(devices·security·keystore·pages·routes) 파일은 범위 밖
- 기준: D-052 ②③⑤·(카), D-053 T2-3 행(done_when: seed-validate·import 테스트 통과, `customer_issued` 줄 팩스 NULL 허용, 기존 CHECK 유지), 0016~0020 관례, `packages/shared/src/seed/schemas.ts`

## 판정: PASS (Medium 1, Low 6)

done_when 3항 모두 충족했다. Medium 1건은 0021이 아직 적용 전이라 지금 고치면 비용이 한 줄이고, 적용한 뒤에는 새 마이그레이션이 필요하다. **커밋 전에 반영하기를 권장한다.**

## 실행 결과 (검수자가 직접 실행)

| 명령 | 결과 |
|---|---|
| `npx vitest run back/db back/jobs back/api/test/insurers.test.ts tooling/seed-validate tooling/erd tooling/docs-api-check --testTimeout=60000 --hookTimeout=180000` | 34 files: 33 통과, 1 skip / 462 tests: 456 통과, 6 skip, 실패 0 (185s) |
| `tsc --noEmit` back/db·back/jobs·back/api | 3개 모두 exit 0 |
| `eslint back/db back/jobs/src back/jobs/test back/api/src/modules/insurers back/api/test/insurers.test.ts` | exit 0 |
| 시드 실측(node 집계) | 47곳·52줄, fixed 26·customer_issued 19·unknown 6·online_only 1, callCenterPhone 보유 47곳. 메모와 일치 |

## 중점 점검

1. **기존 행 fixed 보정 UPDATE**: 안전하다. shared 스키마가 "번호 있음 ⇒ fixed"를 강제하므로(`schemas.ts:53-61`) 이미 적재된 시드 행의 보정 결과는 seed:import가 만들 값과 같다. 번호 없는 행은 `unknown`으로 남고, seed:import를 다시 돌리면 `on conflict do update`가 두 컬럼을 덮어써 시드와 맞춰진다(멱등). 운영자가 고친 값도 재실행하면 덮어쓰이는데, 기존 접수 정보 컬럼과 같은 동작이다(D-017에서 data/가 원천).
2. **CHECK와 NULL**: 기존 CHECK 두 개(번호 형식, 번호가 있으면 verified_at 필수)를 그대로 유지했다. 새 CHECK 세 개는 UPDATE 다음에 추가되므로 기존 행과 충돌하지 않는다. `call_center_phone IS NULL OR ~` 형식이라 NULL을 허용한다. 비대칭 문제는 M1에 적었다.
3. **bz_operator 권한**: 이 권한은 필요하다. 새 CHECK 때문에 운영자가 fixed 줄의 번호를 NULL로 되돌릴 때(D-052 ① 되돌림 절차) mode도 함께 바꿔야 하고, 0006 GRANT(접수 정보 컬럼)와 범위도 같다. 다른 역할의 권한은 바뀌지 않았다. 테이블 단위 SELECT라서 새 컬럼도 자동으로 읽을 수 있고, 쓰기 권한은 추가되지 않았다. DO 블록(소유자 bz_owner)과 REVOKE PUBLIC 관례도 지켰는데, 새 객체가 없어 실제로 하는 일은 없다.
4. **callCenterPhone 줄마다 복사**: D-053 T2-3 행이 `ref.insurer_line` 배치를 명시하고, 운영자는 `ref.insurer`에 UPDATE 권한이 없다(0006). 그래서 이 배치가 맞다. import는 모든 줄에 같은 값을 넣으므로 재실행 시 일관성이 유지된다(L5 참고).
5. **API 노출**: `claimFaxMode`와 `callCenterPhone`(보험사 대표번호)은 개인정보나 민감정보가 아니다. 팩스 원문은 여전히 노출하지 않으며, 테스트가 `not.toContain('0212345678')`로 막고 있다. openapi.json·reference.md·generated.ts가 서로 같고, docs-api-check도 통과했다.
6. **실측 대조**: 시드에서 동적으로 집계해 DB의 mode별 건수와 비교한다(`jobs.test.ts` 새 it). 고정 수치를 박아 두지 않아 시드가 바뀌어도 맞다. 다만 고객센터 번호는 이 테스트에서 검증하지 않는다(L1).
7. **재실행**: 위 표와 같이 전부 통과했다. erd와 docs-api-check의 재생성물도 최신이다.

## 지적

### Medium
- **M1 `0021_m9_insurer_fax_mode.sql:16-17` — DB CHECK가 한 방향만 막는다.** 현재 CHECK는 "fixed면 번호 필수"만 강제한다. 그래서 `customer_issued`·`online_only`·`unknown`이면서 번호가 있는 행이 DB에서 허용된다. shared 스키마는 반대 방향(번호 있음 ⇒ fixed)도 막고, 파일 머리 주석에 "DB CHECK와 같은 규칙"이라고 적혀 있다. 운영자 콘솔에서 번호만 넣으면 이 상태가 생길 수 있고, 그러면 `claims/routes.ts:391`은 mode와 관계없이 `claim_fax_number`를 스냅숏한다. 화면은 "고객이 발급받은 번호 입력"을 안내하는데 발송은 다른 번호로 나가는 불일치, 즉 오발송 위험이 생긴다.
  - 개선안: 제약을 `CHECK ((claim_fax_mode = 'fixed') = (claim_fax_number IS NOT NULL))` 하나로 바꾼다(이름 `insurer_line_fixed_needs_fax` 유지 가능). 앞의 보정 UPDATE 덕분에 기존 행은 모두 만족한다. jobs 테스트에 `unknown`·`customer_issued` 줄에 번호를 넣으면 거부되는 경우 1건을 추가한다.

### Low
- **L1 `jobs.test.ts` 새 it**: 제목은 "고객센터 번호가 시드와 일치"인데 실제 데이터의 `call_center_phone`을 확인하지 않는다. 줄별 `call_center_phone`이 그 보험사 시드의 `callCenterPhone`과 같은지 대조하는 검사를 추가한다(공제처럼 2줄인 곳 포함). 아니면 제목을 고친다.
- **L2 같은 테스트**: 같은 PGlite 인스턴스를 공유하는 앞선 it이 id 7 fixture(ganada non_life)를 남긴다. 실데이터 id 7(kb_insurance non_life)과 겹쳐 덮어써지기 때문에 우연히 건수가 맞는 구조다. 비교할 때 시드 id 집합으로 필터하는 편이 안전하다.
- **L3 보정 UPDATE 미검증**: 테스트는 빈 DB에 마이그레이션을 적용하므로 backfill 경로가 실행되지 않는다. 논리 검토로 확인했지만 운영 절차에 "0021 적용 직후 seed:import 실행"을 적어야 한다. 실행 전에는 customer_issued 19줄과 online_only 1줄이 unknown으로 보인다.
- **L4 `packages/shared/src/seed/schemas.ts:74`**: 주석 "시드 전용 — DB 컬럼 없음(D-052)"은 이제 사실이 아니다. shared 파일이라 Master가 담당을 지정해야 한다.
- **L5 `plan/decisions.md` D-052 ⑤**: "seed:import는 새 필드를 무시"라는 문장에 D-053 T2-3과 0021로 `claimFaxMode`·`callCenterPhone`만 반영되었다는 개정 표기가 필요하다(architect 영역). 운영자가 한 줄의 고객센터 번호만 고치면 줄 사이에 값이 달라질 수 있다는 점도 함께 적어 둔다.
- **L6 의미 겹침**: `fixed`이면서 `fax_unsupported_since`가 있는 줄은 API에서 `claimFaxMode:'fixed'`, `faxAvailable:false`로 나온다. T2-5(화면)는 `faxAvailable`을 우선해야 한다. 이 내용을 T2-5 디스패치에 전달한다.

## 수정 요청 (coder)
1. M1: CHECK를 양방향으로 바꾸고 거부 테스트 1건 추가(커밋 전).
2. L1·L2: jobs 테스트 보강(선택, 같은 수정에 포함 권장).
- L3~L6은 Master가 처리한다(운영 메모, shared 주석, decisions 개정, T2-5 전달).
