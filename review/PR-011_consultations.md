# PR #11 feat/consultations 검수 (code-reviewer, 2026-11-18)

**결과: PASS (코드 기준). 범위 편입과 memo 암호화 대상 여부는 사용자 결정 필요.**

## 차단 이슈
없음.

## 비차단 이슈
1. [범위] 상담·영업관리는 scope-draft §1("그룹·일정·영업관리는 범위 밖")·§3-4("그룹·일정·상담" 후순위)에 있다. 후순위 = 폐기 아님이나 MVP 청구 대리 범위 밖이고 tasks.md 에 TASK 가 없다. bocare 분석 §9 '필수'라는 근거는 bocare 기준이지 우리 스펙 기준이 아니다. 제목 `[범위 추가 제안]` 표시는 적절.
2. [테넌트·담당자 범위] `access.ts` 는 tenant 일치 + (담당 본인 | owner·admin | 배정 assistant) 로 schema.md §7 `owner_scope` 와 같은 판단이다. 단 `summary.ts` 의 `summarizeConsultations`·`customerProgress`·`filterConsultations` 는 viewer 를 받지 않고 호출자가 `filterVisibleConsultations` 를 먼저 적용해야 한다. 거르지 않고 부르면 다른 테넌트·다른 설계사 상담이 집계된다(`consultCustomerKey` 도 tenant 를 포함하지 않아 서로 다른 테넌트의 같은 이름+전화 가망 고객이 합쳐진다). README 에 "집계 전에 반드시 filterVisible" 한 줄과, 가능하면 viewer 를 받는 래퍼를 권장. 최종 강제는 RLS 라 현재 위험은 낮다.
3. [개인정보] `Consultation.phone`·`memo`·`customerName` 이 평문 필드. PR 본문이 인정한 대로 memo 에 병력 등이 들어갈 수 있다. D-024 민감 필드에 memo 가 없다 → 정식 편입 전 결정 필요(사용자 결정 1). admin/owner 도 memo 열람 가능(`canViewConsultation`)하다. schema.md §7 의 "관리자는 비민감 열람" 원칙과 맞으려면 memo 를 민감 필드로 볼지 정해야 한다.
4. [날짜·시간대] 시각은 시간대 없는 문자열이고 `now` 를 인자로 받는다. 서버 UTC/KST 변환은 호출자 몫(README 에 명시)이며 이 엔진 안에서 `Date` 로컬 시간대에 의존하는 곳은 없다(`toMinutes` 는 `Date.UTC`). 윤년은 `isValidLocalDate` 가 처리하고 테스트도 있다. 음력은 해당 없음. 단 `now` 를 UTC 로 넘기면 9시간 어긋나므로 KST 변환 규칙을 정식 편입 때 한 곳에 정할 것.
5. [API 이름] 최상위 export 로 `inPeriod`, `isValidLocalDate`, `toTime24`, `formatTime12`, `LocalDate`, `LocalDateTime` 같은 일반 이름이 나간다. 현재 main·다른 열린 PR 과의 이름 충돌은 찾지 못했다(PR #12 는 `schedule` 접두사 사용). 정식 편입 시 `consult` 접두사 권장.
6. [표현 계층] shared 안에 HTML·CSS 문자열 없음(화면은 `test/poc/consultations`). R2 준수: 내부 패키지 import 없음, lint 오류 0. PoC `innerHTML` 사용 없음(grep), 데이터는 가상값.
7. [공개 API] `index.ts` +1줄(새 export). 기존 API 무변경.
8. 경미: `filterConsultations` 의 전화 검색이 숫자 3자리 이상 + 입력이 숫자·공백·하이픈일 때만 동작(`summary.ts:55-58`). 의도적이나 주석이 없다.

## 변이 검증 (모두 잡힘)
- 테넌트 검사 제거: 2 실패 / 지난 예정 `<`→`<=`: 4 실패 / 겹침 경계 `<`→`<=`: 2 실패 / 오전·오후 뒤집기: 2 실패 / 겹침에서 `status==='scheduled'` 제거: 2 실패 / `canEditConsultation` 항상 true: 1 실패. 테스트는 실패를 실제로 잡는다. 갭: viewer 없이 호출한 집계가 타 테넌트를 섞는 경우의 테스트는 없음(이슈 2).

## 검증 (실행, worktree pr11)
- `vitest run packages/shared/test/consultations.test.ts`: 22/22. `pnpm lint`: 오류 0. `pnpm typecheck`: Done. `pnpm format:check`: 통과.
- 미검증: PoC `npm run check`·smoke 37건(Chromium 필요).

## 범위 추가 제안에 대한 추천
(A) 보류·보존 추천(브랜치 유지, main 병합 보류). 근거: MVP 범위 밖(청구 대리)이고 도달 가능성 평가에서 이미 MVP 가 v0.1 대비 1.7~2배라 1인 개발에 부담이다. 개인정보(memo) 암호화 결정이 선행돼야 서버 저장 설계가 가능하다. 코드 품질은 병합 가능 수준이라, 사용자가 후순위를 앞당기기로 하면 (B) 엔진만 병합(접두사·집계 viewer 보강 후)이 다음 선택.
