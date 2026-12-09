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
| 조직 지표(실적·건수·유지율·가입자 수) | 이번 범위 밖 |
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

## 3. 데이터(0052~)

- `0052`: `app.tenant_role`에 `team_lead` 추가. 열거형 값은 같은 트랜잭션에서 쓸 수 없어 따로 둔다.
- `0053`:
  - `app.tenant.join_code`(UNIQUE, NULL 허용: 개인 조직은 없음).
  - `app.team(id, tenant_id, name, leader_user_id, created_at, updated_at)`. 팀장은 같은 조직의 구성원이어야 한다(`(tenant_id, leader_user_id)` → membership). 한 사람은 한 팀만 이끈다.
  - `app.membership`에 `team_id`, `parent_user_id`(둘 다 같은 조직 안을 가리키는 복합 FK), `status`에 `pending` 추가.
  - 트리거: 상위자 순환 금지, 대표는 상위자 없음, 팀장 역할과 `team.leader_user_id` 일치, 팀장은 자기 팀 신청만 승인.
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

## 5. 가입 화면 단계

1. 유형: 개인 / 조직 만들기 / 조직 참여. 링크로 오면 건너뛰고 조직 이름을 보여 준다.
2. 계정: 이름·이메일·비밀번호.
3. 유형별: 조직 이름 / 코드 입력 → 조직 이름 확인 → 팀·상위자 고르기(선택).
4. 완료: 조직 만들기면 코드·링크 복사, 참여면 "승인 대기" 안내.

## 6. 보안

- 코드 미리보기는 로그인 전 엔드포인트라 IP별 속도 제한을 건다(코드 추측 방지). 8자리 base32 = 약 1조 가지.
- 미리보기는 조직 이름과 팀 이름만, 상위자 고르기는 그 팀 구성원 이름만 준다. 이메일·연락처는 주지 않는다.
- 승인 대기 구성원은 조직 데이터에 접근하지 못한다(인가는 `status = active`만 본다, `plugins/tenant.ts`).

## 7. 남은 결정

- 조직·팀 등록정보 항목(사업자번호·주소·연락처 등).
- 시트의 관리자 열, 플래너 구역.
