# R46: outbox 생산자 판정

> 작성: debugger 세션, 2026-11-21. 기준: main 작업 트리(R10 이후 경로 back/api, back/jobs, back/db). 읽기 전용 조사이며 코드는 바꾸지 않았다.

## 1. 결론

**프로덕션 생산자는 0건이다(확인).** `app.outbox_event`에 INSERT하는 경로는 api·jobs 소스, DB 함수·트리거, shared 어디에도 없다. INSERT는 테스트와 픽스처에만 있다.

**운영 jobs의 `outbox` worker(`outbox:dispatch --loop`)는 끄기를 권고한다.**
- 켜도 처리할 행이 없다.
- 등록된 핸들러도 0개다. 프로덕션 코드 어디서도 `dispatchOnce`를 호출하지 않으므로 핸들러 맵도 없다.

## 2. 생산자 표

| 생산자 | 위치(파일:줄) | 이벤트 | 트리거 동작 | 앱 연결 여부 | 처리기 |
|---|---|---|---|---|---|
| (프로덕션 없음) | — | — | — | — | — |
| 테스트 전용 | back/jobs/test/jobs.test.ts:73, :97 | claim.signed, claim.sent | 테스트가 직접 INSERT | 없음(테스트) | 테스트 안의 임시 핸들러(:82) |
| 테스트 전용 | back/db/test/m2a-audit.test.ts:177, :211 | claim.document_ready, claim.signed | 테스트가 권한·RLS를 검증 | 없음(테스트) | 없음 |
| 픽스처 | back/db/test/fixtures-m2.ts:70 | (픽스처 행) | 테스트 시드 | 없음(테스트) | 없음 |

### 2.1 근거

- **DB 정의**
  - 테이블과 권한은 back/db/migrations/0004_m2a_audit.sql:120-140에서만 정의한다.
  - `GRANT INSERT … TO bz_app`(:138)으로 api가 넣을 권한은 열려 있다. 하지만 api 코드에 INSERT 문이 없다.
- **함수·트리거**
  - 마이그레이션 전체에서 `outbox`를 언급하는 파일은 0004 하나뿐이고, 그 안에는 트리거나 함수가 없다.
  - 동적 SQL(`EXECUTE format`)은 0000_m0_base.sql:24 하나뿐이며 역할을 만드는 용도다.
- **api**
  - back/api 전체에서 `outbox` 검색 결과는 0건이다.
  - 청구 상태 전이는 outbox 없이 직접 UPDATE만 한다.
    - claimDocumentReady: back/api/src/modules/sensitive/index.ts:484, :488
    - transitionClaim: back/api/src/modules/claims/routes.ts:383
- **jobs**
  - back/jobs/src/outbox.ts는 소비 측(`dispatchOnce`, :25)뿐이다.
  - back/jobs/package.json에 실행 스크립트나 bin이 없고, src에 cli도 없다. R44 전이라 `dispatchOnce`의 프로덕션 호출처는 0건이다.
- **shared**
  - packages/shared에서 `outbox` 검색 결과는 0건이다.
  - `DeliveryPort`(packages/shared/src/ports/delivery.ts)는 인터페이스와 `FakeDeliveryPort`뿐이다. back과 front에서 사용하는 곳은 0건이다.
- **web**: front는 outbox에 직접 닿지 않는다. 앱 연결 여부는 api 생산자가 없으므로 판단할 대상이 없다.

## 3. 처리기와 이벤트 종류 대조

| 이벤트(extensibility.md:227 MVP 목록) | 생산자 | 처리기 |
|---|---|---|
| claim.signed | 없음 | 없음 |
| claim.document_ready | 없음 | 없음 |
| claim_target.queued | 없음 | 없음 |
| fax.delivered / fax.failed | 없음 | 없음 |
| sigreq.created / sigreq.submitted | 없음 | 없음 |
| usage.recorded | 없음 | 없음 |

- **처리기 없이 쌓이는 이벤트는 현재 없다.** 생산자가 0건이기 때문이다.
- 나중에 생산자만 먼저 붙이면 문제가 생긴다.
  - 처리기가 없는 이벤트는 `skippedNoHandler`로 건너뛴다(outbox.ts:63-66).
  - 이때 `dispatched_at`이 찍히지 않고 attempts도 늘지 않는다. 그래서 행이 영구히 미처리로 남고, 매 루프마다 다시 조회된다.
  - 이 부분은 코드를 읽고 판단한 것이며, 실행해서 확인하지는 않았다.

## 4. 권고와 오픈 전 조치

1. compose의 `outbox` 서비스는 끄거나 정의하지 않는다(REFACTOR_PLAN §5 compose 행과 같다). R44의 `outbox:dispatch` 명령은 만들어 두되 운영에서는 실행하지 않아도 된다.
2. 오픈 전에 반드시 해야 할 조치는 없다. 생산자가 없으므로 미처리 행이 쌓이거나 데이터가 맞지 않게 될 위험이 없다.
3. 나중에 생산자를 붙일 때의 조건(권고)
   - 생산자, 처리기, worker 활성화를 같은 TASK에서 함께 넣는다.
   - payload 허용 키를 shared zod로 검사하는 기능이 아직 없다(0004:119 주석은 shared zod를 언급하지만 해당 코드는 0건이다). 이 검사를 먼저 추가한다.
   - 처리기가 없는 type은 INSERT 단계에서 거부하거나, 알 수 없는 type을 경보로 알리는 장치를 둔다(§3의 영구 미처리를 막기 위해).
4. `GRANT INSERT … TO bz_app`(0004:138)은 지금 쓰이지 않는 권한이다. 최소 권한 원칙에 따라 생산자가 생길 때까지 회수할지는 architect 판단 사항이다.

## 5. 사용한 명령

```
grep -rniE "outbox" --include='*.ts' --include='*.sql' --include='*.mjs' --include='*.tsx' --include='*.json' -l . | grep -v node_modules | grep -v '\.old'
grep -rniE "outbox|dispatchOnce" . --exclude-dir=node_modules --exclude-dir=.git -l | grep -vE '\.old|/dist/'
grep -niE "outbox" back/db/migrations/*.sql
grep -rliE "outbox" back/db/migrations
grep -rnE "EXECUTE|format\(" back/db/migrations/*.sql
grep -rnE "DeliveryPort|handOff|FakeDeliveryPort" back front
grep -rnE "transitionClaim|'document_ready'|'signed'" back/api/src --include='*.ts'
cat back/jobs/package.json; ls back/jobs/src
```
