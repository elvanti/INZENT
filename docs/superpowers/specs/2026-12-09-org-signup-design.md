# 조직 가입·팀·구성원 설계

2026-12-09. 근거: 사용자 시트 「INZENT 데이터 구성 룰/롤 셋」(조직·팀 구역)과 대화 결정.

## 1. 결정

| 항목 | 결정 |
|---|---|
| 조직 만들기 | 가입할 때 유형을 고른다: 개인 / 조직 만들기 / 조직 참여 |
| 하이어라키 | 조직 → 팀 → 구성원. 구성원은 팀 소속(`team_id`)과 상위자(`parent_user_id`)를 따로 가진다. 조직도 표시에만 쓰고 권한은 역할로 정한다 |
| 역할 | 대표(`owner`) · 관리자(`admin`, 유지) · **팀장(`team_lead`, 새로)** · 플래너(`planner`) · 보조(`assistant`) |
| 조직 코드 | 조직마다 하나. `XXXX-XXXX`(Crockford base32, 헷갈리는 글자 없음). 대표만 다시 발급한다. 다시 발급하면 이전 코드와 링크가 막힌다 |
| 가입 링크 | `/join?code=<코드>[&team=<팀 id>]`. 조직을 만들 때 자동으로 생긴다. 대표·관리자·팀장·플래너가 복사할 수 있고 보조는 못 본다 |
| 링크·코드로 들어온 사람 | **승인 대기**(`membership.status = pending`). 대표·관리자는 전체를, 팀장은 자기 팀으로 신청한 사람을 승인한다. 일괄 승인할 수 있다 |
| 이메일 초대 | 지금처럼 둔다(역할을 정해 보내고 수락하면 바로 구성원) |
| 상위자 지정 | 가입자가 고르거나(코드 확인 뒤, 같은 팀 이름만 보임) 링크의 팀으로 정해지고, 대표·관리자·팀장이 바꿀 수 있다. 정하지 않으면 팀장, 팀도 없으면 대표 |
| 대표·관리자 | 여러 명. 관계 테이블 `tenant_officer`(§3) |
| 실적 통계 | 조직·팀별 1일 단위 기록 테이블(§3 `0058`). 지표는 행으로 두어 나중에 더한다 |
| 개인 조직 | 조직을 만들거나 참여하는 가입자에게는 만들지 않는다. 이미 개인으로 가입한 사람은 설정에서 코드를 넣어 참여 신청한다 |

## 2. 권한(시트 → 권한 이름)

권한 이름은 추가만 한다(E3). 관리자 열은 시트에 아직 없어 지금 관리자 범위(비민감 관리)를 따른다.

| 시트 행 | 권한 | 대표 | 관리자 | 팀장 | 플래너 | 보조 |
|---|---|---|---|---|---|---|
| 조직 조회 | (로그인한 구성원 모두) | O | O | O | O | O |
| 조직·등록정보 수정 | `tenant.settings` | O | O | | | |
| 대표자 수정(이전) | `tenant.transfer_ownership` | O | | | | |
| 초대 링크 생성(코드 재발급) | `join_code.rotate` | O | | | | |
| 초대 링크 조회 | `join_code.read` | O | O | O | O | |
| 팀 생성·삭제 | `team.manage` | O | O | | | |
| 팀 수정·팀 등록정보 | `team.update` | O | O | O(자기 팀) | | |
| 팀장 임명 | `team.lead.appoint` | O | | | | |
| 참여 승인 | `member.approve` | O | O | O(자기 팀) | | |
| 팀·상위자 바꾸기 | `member.place` | O | O | O(자기 팀) | | |

- "자기 팀" 범위는 권한표가 아니라 유스케이스(도메인 `organization`)와 DB 트리거가 본다.
- 시트의 "조직 등록정보 수정 = 대표만"은 관리자 열이 정해지면 다시 맞춘다. 지금 관리자에게 `tenant.settings`(팩스 설정)가 있기 때문이다.

## 3. 데이터(0056~)

- `0056`: `app.tenant_role`에 `team_lead` 추가. 열거형 값은 같은 트랜잭션에서 쓸 수 없어 따로 둔다.
- `0057`:
  - `app.tenant`에 `join_code`(UNIQUE, NULL 허용: 개인 조직은 없음), `phone`, `intro`. 팩스 API 키는 기존 `app.tenant_fax_setting`(0048, 1:1, 비밀 키는 서버 키로 감쌈)을 그대로 쓴다.
  - **대표·관리자는 여러 명**(2026-12-09 결정). 관계 테이블 `app.tenant_officer(tenant_id, user_id, office('owner'|'admin'), appointed_by, appointed_at)`, PK `(tenant_id, user_id)`, `(tenant_id, user_id)` → membership.
    - 직책의 정본은 이 테이블이고, `membership.role`은 트리거가 맞춘다(인가는 지금처럼 `membership.role`을 읽는다). 해임하면 역할은 플래너로 돌아간다.
    - `membership_one_owner`(조직당 대표 1명) 인덱스를 없애고 "활성 대표가 최소 1명" 트리거로 바꾼다.
    - 대표는 대표·관리자를 임명·해임하고, 관리자는 직책을 임명하지 못한다. 마지막 대표와 자기 자신은 해임할 수 없다.
    - 결과: 해지·결제 같은 대표 전용 일을 대표 누구나 할 수 있다. 소유권 이전(`tenant.transfer_ownership`)은 "대표 임명·해임"으로 바뀐다.
  - `app.team(id, tenant_id, name, description, leader_user_id, created_at, updated_at)`. 팀장은 같은 조직의 구성원이어야 한다(`(tenant_id, leader_user_id)` → membership). 한 사람은 한 팀만 이끈다. 다른 필드는 정해지는 대로 더한다.
  - `app.membership`에 `team_id`, `parent_user_id`(둘 다 같은 조직 안을 가리키는 복합 FK), `status`에 `pending` 추가.
  - 트리거: 상위자 순환 금지, 대표는 상위자 없음, 팀장 역할과 `team.leader_user_id` 일치, 팀장은 자기 팀 신청만 승인.
  - 팀장 임명(`app.appoint_team_lead`, 2026-12-11 결정): 그 팀의 활성 플래너·보조 중 상위자가 없거나, 이전 팀장이거나, 팀 밖 사람인 사람을 새 팀장 아래로 옮긴다. 팀 안에서 다른 팀원 아래에 있는 사람은 그대로 둔다. 새 팀장의 상위자는 팀 밖에서 가장 가까운 윗사람으로 올린다(순환 방지).
- `0058` 실적 통계(지표를 나중에 더할 수 있게, 칼럼이 아니라 행으로):
  - `ref.stat_metric(key, label, unit('count'|'ratio'|'krw'), scopes('tenant','team'), active, sort)`. 지표를 더할 때는 이 표에 한 행을 넣고 배치 계산만 추가한다(스키마 변경 없음).
  - `app.tenant_daily_stat(tenant_id, day, metric, value, base)` PK `(tenant_id, metric, day)`.
  - `app.team_daily_stat(tenant_id, team_id, day, metric, value, base)` PK `(team_id, metric, day)`.
  - `base`는 비율 지표의 분모다. 비율은 `value/base`로 읽는다. 그래서 기간 합산·팀 → 조직 재집계를 할 때 평균의 평균이 되지 않는다.
  - 날마다 그날의 팀 소속으로 기록한다. 구성원이 팀을 옮겨도 지난 기록은 바뀌지 않는다.
  - 구성원(bz_app)은 읽기만, 쓰기는 배치 작업(bz_jobs, `jobs stats:daily`)만 한다. 같은 날을 다시 돌리면 덮어쓴다(멱등).
  - 첫 지표: `customer_count`(고객 수), `insured_count`(보험 가입자 수: `existing` 계약이 하나 이상 있는 고객), `retention_rate`(보험 유지율).
    - 유지율은 지금 계산할 수 없다. `app.policy`에 해지·실효 상태와 날짜가 없기 때문이다(`contract_status`는 `existing`·`planned`뿐). 지표 행만 두고 `active = false`로 두었다가, 계약 상태 칼럼과 기준(몇 회차)이 정해지면 켠다.
  - DEFINER 함수: `app.signup_org`(사람 + 조직(kind=org, 코드) + 대표), `app.signup_join`(사람 + 승인 대기 구성원, 개인 조직 없음), `app.join_by_code`(로그인한 사람의 참여 신청), `app.join_preview`(코드 → 조직 이름·팀 목록, 로그인 전).
  - `ref.role_permission` 시드에 새 권한·역할 행.

## 4. 구조(모듈러 모놀리스 + 헥사고날)

```
packages/shared/src/organization/        도메인(순수, I/O·시계·난수 모름)
  domain/join-code.ts    코드 형식·정규화·생성(난수는 주입)
  domain/hierarchy.ts    순환 검사·조직도 트리·기본 상위자
  domain/approval.ts     누가 누구를 무슨 역할로 승인·배치할 수 있나
  index.ts               유일한 공개 면

back/api/src/modules/organization/       tenant·team·membership 쓰기의 주인
  routes.ts   HTTP 어댑터(검증·권한·응답만)
  service.ts  유스케이스: signupOrg, previewJoin, signupJoin, requestJoin,
              listJoinRequests, approve, reject, rotateJoinCode,
              createTeam, updateTeam, deleteTeam, appointLead, place, orgChart
  repo.ts     Postgres 어댑터
  index.ts    공개 면(auth 의 가입이 여기를 부른다)

front/web/src/features/auth/   단계형 가입(model/ 에 단계 상태기계)
front/web/src/features/org/    코드·링크 복사, 승인 대기, 팀, 조직도
```

- 새 모듈은 `service.ts`가 있으므로 lint A2(routes → repo 금지)가 걸린다.
- 기존 `tenants`·`members` 모듈의 SQL은 옮기지 않는다(범위 밖). 새 코드만 이 구조로 짓는다.
- 최종 규칙은 DB 트리거, 앱 검사는 빨리 거절하려는 것(AGENTS §4).

### 4-1. API(modules/organization)

| 경로 | 문지기 | 내용 |
|---|---|---|
| `POST /auth/signup/org` | 없음(IP 제한) | 조직 만들기 가입. 가입자 = 대표, 조직 코드 발급 |
| `POST /auth/signup/join` | 없음(IP 제한 넓게) | 조직 참여 가입. 승인 대기로만 들어간다 |
| `GET /join/:code`, `/join/:code/members` | 없음(IP 제한) | 코드 미리보기(조직·팀 이름), 상위자 후보(이름만) |
| `GET·POST /me/join-requests` | 로그인 | 내 승인 대기 신청, 이미 가입한 사람의 코드 입력 |
| `GET·PATCH /org` | 구성원 · `tenant.settings` | 조직 정보·코드(보조는 null)·대표 목록, 이름·전화·소개 |
| `POST /org/join-code/rotate` | `join_code.rotate` | 코드 다시 발급. 이미 가입·대기 중인 사람은 그대로 |
| `GET /org/chart` | 구성원 | 팀 + 활성 구성원(팀·상위자) |
| `GET /org/join-requests`, `POST .../approve`·`.../reject` | `member.approve` | 승인 대기(팀장은 자기 팀만), 최대 100건 일괄 |
| `PUT /org/members/:id/placement` | `member.place` | 팀·상위자 바꾸기 |
| `PUT /org/members/:id/office` | `tenant.transfer_ownership`(대표, 최근 MFA) | 대표·관리자 임명·해임 |
| `POST·PATCH·DELETE /org/teams…`, `PUT …/leader` | `team.manage`·`team.update`·`team.lead.appoint` | 팀, 팀장 임명 |
| `GET /org/stats` | 구성원 | 지표 하나의 기간(최대 366일) 1일 값 |

가입(비밀번호 해시·IP 제한)은 auth 모듈이 맡고 조직 쓰기는 이 모듈 service 를 부른다(`organization/index.ts`).

### 4-2. 트랜잭션·병목

- 비밀번호 해시(argon2)는 트랜잭션 밖. 트랜잭션은 DB 함수 한두 번으로 짧다.
- 감사 기록(`audit.append`)은 체인 머리 행을 `FOR UPDATE` 로 커밋까지 쥔다. 그래서 트랜잭션 맨 끝에 남긴다. 로그인 전·조직 선택 전 참여 신청은 0011 가드 때문에 플랫폼 체인(대상 = 조직 id)에 남는다.
- 일괄 승인·거절: 한 트랜잭션, 건마다 savepoint(하나가 실패해도 나머지 반영), 사람 id 순으로 잠가 승인자 둘이 겹쳐도 교착하지 않는다. 한 번에 100건까지(체인 잠금을 오래 쥐지 않게). 대표 유지 제약 트리거는 대표 행이 바뀔 때만 돈다.
- 조직 코드 충돌(32^8)은 새 트랜잭션으로 최대 3번 다시 시도.
- 참여 가입 IP 제한은 시간당 500(한 지점 NAT 에서 수백 명 동시 가입), 일반 가입은 20 그대로. 코드 대입은 미리보기 제한(15분 300)이 늦춘다.
- 통계 조회는 PK `(tenant_id|team_id, metric, day)` 범위 스캔.

### 4-3. 정규화에서 일부러 둔 중복

- `tenant_officer` 는 `membership.role`(owner·admin)의 거울이다. 임명자·임명 시각을 남기려고 테이블로 두고, 트리거 하나(`membership_sync_officer`)만 쓴다. 권한 검사는 계속 `membership.role` 을 읽는다.
- `team.leader_user_id` 와 `membership.role = 'team_lead'` 도 두 곳이다. 둘 다 `app.appoint_team_lead`·`set_officer`·팀 삭제 트리거만 바꾼다(직접 수정은 정책·가드가 막는다).

## 5. 가입 화면 단계(절차적 UX, `features/auth`)

| 유형 | 단계 |
|---|---|
| 개인 | 가입 방법 → 계정 → 확인(가입하면 바로 서비스로) |
| 조직 만들기 | 가입 방법 → 조직 정보 → 계정 → 확인 → 완료(코드·가입 링크 복사) |
| 조직 참여 | 가입 방법 → 조직 코드(확인 → 조직 이름, 팀·상위자 고르기) → 계정 → 확인 → 완료(승인 대기 안내) |
| 가입 링크(`/join?code=…&team=…`) | 가입 방법을 건너뛰고 코드·팀이 채워진 조직 코드 단계부터 |
| 초대 링크에서 넘어옴 | 계정 → 확인(개인 가입, 가입 뒤 초대 수락으로 돌아감) |

- 한 화면에 한 가지만 묻는다. 위에 진행 표시(`Stepper`, `aria-current="step"`, "n/N 단계"), 단계가 바뀌면 제목으로 초점.
- 단계마다 검사하고 통과해야 [다음]. 오류는 손댄 칸만. [이전]으로 가도 입력은 남는다.
- 코드는 [확인]으로 서버 미리보기를 거친 같은 코드여야 다음으로(입력을 바꾸면 다시 확인).
- 확인 단계에서 모은 값을 보여 주고 항목별 [고치기]. 보낸 뒤 서버가 거절하면 고칠 단계로 돌아간다(이미 쓰는 이메일 → 계정, 코드 → 조직 코드).
- 비밀번호는 독립 fetch(`authApi`)로만 보내고, 완료 화면으로 넘어가면 상태에서 지운다. 완료 화면의 [시작하기]에서 세션을 연다.
- 로그인한 사람이 가입 링크를 열면 코드 확인 → [참여 신청]만(`POST /me/join-requests`). 조직 선택 화면에 승인 대기 목록과 "조직 코드로 참여 신청" 링크.
- 상태기계는 `model/signupWizard.ts`(순수, 단위 테스트).

## 5-1. 조직 관리 화면(`features/org`, `/organization?tab=`)

| 탭 | 보는 사람 | 내용 |
|---|---|---|
| 구성원·초대 | 대표자·관리자 | 역할 변경, 이메일 초대, 보조자 배정, 팩스 설정(기존) |
| 승인 대기 | 대표자·관리자·팀장 | 골라서(전체 선택) 한꺼번에 승인·거절. 100건씩 나눠 보내고 실패한 건은 이유를 보인다. 팀장은 자기 팀 신청만, 자기 팀으로만 |
| 조직도 | 구성원 모두 | 그래프(React Flow + d3-hierarchy 배치)가 기본, 목록(세로 들여쓰기)도 있다. 팀으로 좁혀 보기, 하위 접기, [배치]로 팀·상위자 바꾸기(권한 있는 사람만) |
| 팀 | 구성원 모두 | 만들기·지우기(대표자·관리자), 이름·설명 고치기(+자기 팀 팀장), 팀장 임명(대표자) |
| 조직 정보 | 구성원 모두 | 조직 코드·가입 링크 복사(팀을 고르면 그 팀 링크, 보조자 제외), 코드 다시 발급(대표자, 확인 창), 이름·전화·소개(설정 권한), 대표자·관리자 임명·해임(대표자) |

- 조직도 그래프 라이브러리(`@xyflow/react`)는 실행 중 `<style>`을 넣지 않는다(정적 `base.css` + React style 속성 = CSSOM). 조직도를 열 때만 받는 지연 청크다. 번들 안의 `reactflow.dev` 문자열(저작자 표시·오류 안내)은 표시를 끄고(`hideAttribution`) CSP 검사 허용 목록에 그 청크로만 넣었다.
- 그래프는 jsdom 에서 그릴 수 없어 배치 계산(`model/graphLayout.ts`)만 단위 테스트한다. 화면 흐름 테스트는 목록 보기로 한다.

## 6. 보안

- 코드 미리보기는 로그인 전 엔드포인트라 IP별 속도 제한을 건다(코드 추측 방지). 8자리 base32 = 약 1조 가지.
- 미리보기는 조직 이름과 팀 이름만, 상위자 고르기는 그 팀 구성원 이름만 준다. 이메일·연락처는 주지 않는다.
- 승인 대기 구성원은 조직 데이터에 접근하지 못한다(인가는 `status = active`만 본다, `plugins/tenant.ts`).

## 7. 남은 결정

- 조직·팀 등록정보 항목(사업자번호·주소·연락처 등).
- 시트의 관리자 열, 플래너 구역.
- 통계 열람 범위(지금은 조직 구성원 전원).

## 8. 정한 것(2026-12-09)

- 팀 실적은 조직의 것이다. 팀을 지우면 그 팀의 1일 통계도 지운다(`team_daily_stat` ON DELETE CASCADE). 조직 통계는 남는다.
- 화면·오류 문구에서 `owner` 는 "대표자"로 부른다(이전 "소유자").
- 코드 재발급은 새로 들어오는 문만 바꾼다. 이미 가입·승인 대기 중인 사람은 그대로 둔다.
