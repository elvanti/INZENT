# Tasks

> 작성: planner / v0.3 / 2026-11-11 (D-024·PoC 결과·환경 제약 반영; v0.3: 001b·001c·004 완료, 100~103 부분 완료, 004 검수 권고 후속, N38 반영, 조사 결과 반영). 마일스톤·결정 대기 근거는 `plan/roadmap.md`. 규칙은 `AGENTS.md`(§4 병렬, §5 보고, §8 검증 게이트).
> 모든 구현 TASK는 AGENTS.md §8 흐름(coder → debugger 실제 실행 → reviewer 독립 판정 → UI는 web-tester → Master 커밋)을 따른다. 표에는 **주 담당**만 쓴다.
> v0.4(2026-11-18, architect가 planner 역할로 갱신): 협업자 PR 검토 결정 D-025~D-036 반영. TASK-004d(CI postgres:17 잡) 신설, 012·036·013·014·015·016·017·031·032·044·063·075·080·082·084의 done_when·선행·파일 영역 보강. Q-P6 해소(D-025).
> v0.5(2026-11-27, architect가 planner 역할로 갱신): D-060(서버 측 암호화, D-024 대체)·D-061(인증·세션) 반영. **SE 트랙 신설**(§2 끝), M-ENC 미완료 TASK와 UX-25·40·41 대체, UX-22~24·27·42~45·90 선행·내용 정정.
> v0.1 대비 변경: ① 암호화 TASK를 D-024(기기 보관 키·브라우저 복호화·`mfa_at` 게이트)로 재정의, '세부 확정 대기'는 제거하고 사용자 미결에 묶인 것만 '결정 대기' ② TASK-034 대체, scope-draft §5-11 P-1~P-8 매핑(§2 M0) ③ 상태 갱신 ④ 환경 제약(Docker·PG 없음) 반영 ⑤ S2 인스턴스+compose 안(N34) 반영.

## 0. 범례

- **status**: `완료` / `진행 중` / `착수 가능` / `선행 대기`(선행 TASK 미완료) / `환경 대기`(Docker·PostgreSQL 필요, §1) / `결정 대기`(사용자 미결에 묶임, 어느 결정인지 병기) / `검증 대기`(수행됨, reviewer 게이트 중)
- **병렬 트랙**: A 플랫폼·DB · B 인증·API · C UI · D 암호화 · E 고객 · F 청구 · G 문서·전달 · H 데이터 · I 인프라·배포 · P PoC · R 조사. 같은 트랙 안은 파일 영역이 겹치므로 직렬, 다른 트랙은 병렬 가능.
- **단일 소유 영역**: `packages/db`(트랙 A만). **루트 `pnpm-lock.yaml`**: 새 workspace 패키지·의존성 추가는 lockfile을 바꾸므로 **동시에 한 TASK만**(§3 lockfile 슬롯 대기열). `test/poc/**`는 workspace 밖 독립 `package.json`(`--ignore-workspace`)이라 lockfile과 무관.
- 사용자 미결(2026-11-11 기준): **N25, N28, N29, N30, N31**(암호화·PDF), N32·N37(PoC 교체·Expo 셸), N33·N36(디자인), N34(S2 형태), **N38**(crypto-worker 제거, 추천 A), N35(문자 벤더), N19·N6 잔여·N27·N26·N20~N22·N1·N7. 이 외 이유로는 '결정 대기'를 쓰지 않는다.

## 1. 환경 제약과 지금 바로 병렬 착수 가능한 TASK

**환경**: 이 머신에 Docker·PostgreSQL이 없다. 로컬 PG가 필요한 TASK(마이그레이션 적용·RLS·통합 테스트·compose)는 '환경 대기'다. SQL·코드는 쓸 수 있어도 **실행 검증이 불가**하므로 AGENTS.md §8상 완료 판정을 못 낸다. 해소 방법은 사용자 선택(→ 질문 Q-P6): (a) Docker Desktop 설치 (b) Homebrew PostgreSQL 17 설치 (c) 임베디드 PG npm 패키지(테스트 전용). **→ 2026-11-18 D-025로 해소**: 로컬·단위는 PGlite(c), 실제 PG17·LOGIN 역할·node-postgres 풀 검증은 CI `postgres:17` 서비스 잡(TASK-004d). TASK-004d 초록이 TASK-014 착수 전 게이트다. '환경 대기' TASK는 PGlite 단위 검증 + TASK-004d 잡 통과로 완료 판정한다.

환경 대기 TASK: 003, 010, 011, 012, 013, 018, 036, 040, 052, 061, 070(DB 부분), 080, 090, 092 및 015·016·017·033의 **통합 테스트 부분**.

### 지금 병렬 착수 가능(Docker·PG 없음 전제 유지, 파일 영역 겹침 없음, lockfile 슬롯은 한 번에 하나)

| 묶음 | TASK | 담당 | 파일 영역 | lockfile |
|---|---|---|---|---|
| ① | **TASK-019** `packages/shared` | coder | `packages/shared/**` | **슬롯 1번(유일)** |
| ② | **TASK-004b** 경계 lint 보강(상대 경로 우회·규칙 중첩·R9) | coder | 루트 eslint 설정, `tooling/**` | 없음(린트 플러그인 추가가 필요하면 슬롯 대기) |
| ③ | **TASK-004c** `ci.yml` 보강 | devops | `.github/workflows/**` | 없음 |
| ④ | **TASK-002b** 하네스 보강(X25519·hpke decap 항목, 우선순위 시나리오 틀; 실기기 실행은 아래 '실기기 대기') | debugger | `test/poc/webcrypto-key-persistence/**`(workspace 밖) | 없음 |

슬롯 대기열(§3): 019 → 030 → 078 → 050 → 014 → 020 → 021. ①이 머지되기 전에 030을 시작하지 않는다.
CI 설정(`.github/workflows/**`, 공유 파일) 직렬: 004c → **004d**(D-025, 014 게이트) → 097. 같은 시간에 한 TASK만 수정한다.

**실기기·사람 대기(결정 불필요, 사용자 기기·HTTPS/LAN·도메인 필요)**: TASK-002b(실기기 실행), 071b, 102b, 103b. 우선순위는 002b·034 항목 참조.
**사용자 결정 대기**: N25(033b·038), N28(072·074), N29(038), N30(085b), N31(039), N32·N37(034·095), N33·N36(005b), N34(093), N35(076), N19(073·074), N1(046b), N38(010·090·093 구성 확정), N6 잔여·N27(082), N26(085).

## 2. TASK 목록

### M0 — 스캐폴딩·토큰·로컬환경·PoC·조사

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-001 | 모노레포 스캐폴딩 + `packages/design-tokens` | coder | **완료**(커밋 9f53011, code-reviewer PASS·권고 5) | A | 루트 설정, `packages/design-tokens/**` | - |
| TASK-001b | 토큰 v0.3 동기화 + 검수 권고(R1~R5) 반영 | coder | **완료**(커밋 db3ce65 계열) | C | `packages/design-tokens/**` | 001 |
| TASK-001c | 의미 색 밖 토큰의 참조를 로드 시점에 차단 | coder | **완료**(커밋 7a3d6d5) | C | `packages/design-tokens/**` | 001b |
| TASK-002 | WebCrypto non-extractable 키 영속 PoC | debugger | **부분 완료**(데스크톱 Chrome만 확인: 생성·재시작 후 로드·유실 감지·덮어쓰기. 실기기 미검증) | P | `test/poc/webcrypto-key-persistence/**` | - |
| TASK-002b | 위 PoC 실기기 확장(P-1): iOS Safari 탭·홈 화면 PWA·Android Chrome·데스크톱 Safari/Firefox/Edge, `persist()` 결과, 7일 미사용·OS 업데이트 후. **하네스에 X25519 지원 항목과 hpke decap 확인 추가(P-5, TASK-101 결과)**. 실기기 우선순위는 done_when 참조(storage-eviction §4) | debugger + 사용자 기기 | 착수 가능(하네스 보강) / 실기기 실행은 사용자 협조 | P | `test/poc/webcrypto-key-persistence/**`, 결과 `…/results/**` | 002, 100(부분), 101(부분) |
| TASK-003 | 로컬 compose(postgres 영속 볼륨·minio·mailpit) + `.env.example` | devops | **환경 대기**(Docker, Q-P6) | I | `infra/docker/**`, `.env.example` | 001 |
| TASK-004 | 공통 lint·format·tsconfig·vitest·CI + 경계 lint(E7) | coder | **완료**(커밋 fa809d2, CI 첫 실행 success, reviewer PASS·권고 4) | A | 루트 lint/tsconfig, `tooling/**`, `.github/workflows/**` | 001 |
| TASK-004b | 004 후속(검수 권고 1·참고): ① 경계 lint의 **상대 경로 import 우회**(`../../packages/*`, `../../apps/*`) 차단 ② 규칙 중첩 시 **뒤 항목만 적용되는 문제** 해소 ③ **경계 규칙 R9**: `apps/api/src/modules/sensitive` 외부 import 금지, `bz_crypto` 풀 생성 위치를 그 모듈로 제한 [제안, N38 추천 A 전제 — N38 결과에 따라 R9 폐기·수정 가능] | coder | 착수 가능 | A | 루트 eslint 설정, `tooling/**` | 004 |
| TASK-004c | 004 후속(검수 권고 2~4): `ci.yml`에 `permissions: contents: read`, `concurrency`, `git status --porcelain` 기반 **untracked 생성물 검사**, **액션 SHA 고정 정책**(정책 문서화 + 적용) | devops | 착수 가능 | A/I | `.github/workflows/**`, 정책 문서는 `docs/infra/**` | 004 |
| TASK-004d | **CI `postgres:17` 서비스 컨테이너 잡**(D-025): `packages/db` 테스트(격리·RLS·마이그레이션)를 PGlite와 같은 코드로 **실제 LOGIN 역할(bz_app·bz_crypto·bz_jobs·bz_operator) + node-postgres 풀**에서 실행. 마이그레이션은 bz_owner 구성원 연결로 적용(D-029) | devops | 선행 대기 | A/I | `.github/workflows/**` — **공유 파일(CI 설정, AGENTS §6.1): 004c·097과 동시 수정 금지, 착수 전 Master 공지** | 004c, 010, 012 |
| TASK-097 | **엄격 CSP + 서드파티 0 CI 검사**: 빌드 산출물·HTML에 외부 오리진 참조(스크립트·폰트·이미지·분석 SDK) 0건, CSP 헤더 정책 검증. MVP 필수, 규모 S | coder | **완료**(커밋 427f04b, 2026-11-20) | I/C | `tooling/csp-check/**`, `.github/workflows/**` | 020, 094 |
| TASK-005 | 컬러 규정집 확정 | designer | **완료**(DESIGN_SPEC v0.3, 커밋 d33c234) — 재검증은 ⑤ | C | `design/**` | - |
| TASK-005b | D-018 개정(N33: 코드블록=생성 사본)·px/rem(N36) 반영 | designer | **결정 대기(N33, N36)** | C | `design/**` | 005 |
| TASK-006 | 스펙을 `tokens.json`에 반영 | coder | 사실상 수행(001b에 포함), **검증 대기** | C | `packages/design-tokens/**` | 001b |
| TASK-011 | RLS + `SET LOCAL app.tenant_id` 트랜잭션 래퍼 PoC(Drizzle) | debugger | **환경 대기**(PG) | P | `test/poc/rls-set-local/**` | PG |
| TASK-071 | pdf-lib 한글 서브셋·PDF 오버레이 PoC | debugger | **완료**(커밋 d3645c9): 브라우저 생성 가능 근거(헤드리스 Chrome·Node 바이트 동일). 한계: fontkit 1.1.1 서브셋 버그→우회 패치 필요, 렌더 비교 테스트 필요, 모바일 미검증 | P | `test/poc/pdf-overlay/**` | - |
| TASK-071b | PDF 모바일 실측(P-3 브라우저 부분): iPhone Safari·저사양 Android Chrome, 첨부 50장 시간·메모리 | debugger + 사용자 기기 | 착수 가능(사용자 협조) | P | `test/poc/pdf-overlay/results/**` | 071 |
| TASK-034 | **(대체)** 웹뷰 키 영속성 + 브라우저 PDF 내보내기 실기기 PoC: P-1 웹뷰 부분(WKWebView·Android WebView), P-3 웹뷰, P-4(blob 다운로드·공유 시트 브릿지), P-6(Android Auto Backup 제외). 시나리오 우선순위는 storage-eviction §4의 3(iOS 웹뷰 S3·앱 업데이트·재설치·재부팅·저장 공간 압박) → 4(iCloud 백업→새 기기 복원 후 키 복제 여부) → 5(Android Auto Backup 백업→삭제→복원, 제외 규칙 적용 후 재확인). **구 PRF PoC는 폐기**(D-024로 목적 소멸) | debugger | **결정 대기(N32 교체 승인, N37 일회성 Expo 셸 허용)** | P | `test/poc/expo-webview-shell/**`(N37 A), 결과 `test/poc/**/results/**` | N32, N37, 002b, 071b |
| TASK-091 | Lightsail 확인 사항 조사 | researcher | **완료**(`info/2026-11-11_lightsail-checks.md`): 컨테이너 서비스에 영속 볼륨 없음 → 인스턴스+compose 권고(N34) | R | `info/**` | - |
| TASK-100 | P-2 ITP 7일 상한의 홈 화면 PWA·WKWebView·persisted 오리진 적용, iOS 저장 압박 퇴출 정책 1차 자료 | researcher | **부분 완료**(커밋 2e7de9f, `info/2026-11-11_storage-eviction.md`). [불명] 항목은 실기기 PoC로 이관(002b·034) | R | `info/2026-11-11_storage-eviction.md` | - |
| TASK-101 | P-5 WebCrypto X25519 지원 범위, HPKE 라이브러리(hpke-js 등)의 non-extractable 키 동작 | researcher | **부분 완료**(커밋 db38c14). 실기기 PoC 필요 → 002b 하네스(X25519·hpke decap) | R | `info/2026-11-xx_x25519-hpke.md` | - |
| TASK-102 | P-7 Trusted Types Safari 지원, 같은 사이트 하위 도메인 iframe 저장소 분할(웹뷰 포함) | researcher | **부분 완료**(커밋 db38c14). 실기기 PoC 필요 → 102b | R | `info/2026-11-xx_vault-origin.md` | - |
| TASK-102b | **P-7 대응(102 후속) 실기기 PoC**: 격리 오리진 채택 기준 = **same-site 하위 도메인 iframe의 IndexedDB(키) 영속**(Safari 탭·홈 화면 PWA·웹뷰, 저장소 분할·7일 후 포함). 결과는 094·099 입력 | debugger + 사용자 기기·도메인 | 선행 대기(사용자 협조: 도메인·HTTPS, 002b 하네스 재사용) | P | `test/poc/vault-origin/**` | 102, 002b |
| TASK-103 | P-8 Vercel(web)·AWS(api) 하위 도메인에서 refresh 쿠키 동작, Safari 서버 설정 쿠키 수명 제한 | researcher | **부분 완료**(커밋 db38c14). 실기기 PoC 필요 → 103b | R | `info/2026-11-xx_cookie-subdomain.md` | - |
| TASK-103b | **P-8 대응(103 후속) 실기기 PoC**: **Safari 쿠키 수명 실측**(서버 설정 HttpOnly/Secure/SameSite refresh 쿠키의 만료·7일 상한·하위 도메인 간 전송). 결과는 015·093 입력 | debugger + 사용자 기기·도메인 | 선행 대기(사용자 협조: 도메인·HTTPS) | P | `test/poc/cookie-subdomain/**` | 103 |

**scope-draft §5-11 P-1~P-8 매핑**

| P | 내용 | TASK | 상태 |
|---|---|---|---|
| P-1 | 키 영속성 | 002(데스크톱 완료) → 002b(브라우저·PWA 실기기) → 034(웹뷰) | 부분 완료 / 착수 가능 / 결정 대기 |
| P-2 | ITP·퇴출 | 100(부분 완료) → 불명 항목은 002b·034 | 부분 완료 / 실기기 대기 |
| P-3 | PDF 한글·50장 | 071(완료) → 071b(모바일 브라우저) → 034(웹뷰) | 완료 / 착수 가능 / 결정 대기 |
| P-4 | 웹뷰 PDF 내보내기 | 034 | 결정 대기 |
| P-5 | X25519·HPKE | 101(부분 완료) → 002b 하네스 | 부분 완료 / 착수 가능 |
| P-6 | Android Auto Backup | 034 | 결정 대기 |
| P-7 | 격리 오리진 | 102(부분 완료) → 102b | 부분 완료 / 실기기 대기 |
| P-8 | 쿠키·하위 도메인 | 103(부분 완료) → 103b | 부분 완료 / 실기기 대기 |

done_when:
- **001b**: 토큰 빌드·검사 통과, 권고 R1(의미→의미 참조 오류), R2(순환 메시지), R3(이름 충돌 감지) 조치, reviewer PASS.
- **002b**: 대상별 유지/소실 표(키 ID·생성 시각 일치 여부, `lossDetected`, `persisted()`), 실행 JSON 첨부, N31 재입력 빈도 추정에 미치는 영향 한 단락. 하네스에 **X25519 `generateKey`/`deriveBits` 지원 여부 항목과 hpke decap(non-extractable 개인키) 확인** 포함, 대상별 지원 표. 실기기 우선순위(storage-eviction §4): ① iOS 홈 화면 PWA에서 8일 미사용 후 키 유지 + 탭에서 만든 키가 PWA에서 안 보이는지(분리 확인) ② iOS Safari 탭 7일 삭제 재현(기준선) 후 `persist()` 요청 효과 ③ Android Chrome·PWA의 persisted 값·저장 공간 압박 후 퇴출·사용자 삭제 경로별 영향 ④ 사용자 삭제 경로(방문 기록·사이트 데이터·시크릿)별 키 유무, '교차 사이트 추적 방지' 끈 상태 Safari 동작. (웹뷰·백업 복원 항목 3~5는 034.)
- **004b**: 상대 경로 import(`../../packages/*`, `../../apps/*`) 위반을 넣으면 lint 실패, 경계 규칙 여러 개가 겹쳐도 모든 규칙이 적용됨을 확인하는 테스트(뒤 항목만 적용되는 현상 재현 후 해소), R9 위반(`modules/sensitive` 외부 import, 그 밖에서 `bz_crypto` 풀 생성)이 lint 실패. R9는 N38 결정 후 확정.
- **004c**: `ci.yml`에 `permissions: contents: read`·`concurrency`, untracked 생성물이 있으면 CI 실패(`git status --porcelain` 비어 있음 확인), 모든 액션이 SHA 고정이거나 비고정 허용 근거가 정책 문서에 있음, 실제 Actions 실행 success.
- **004d**: PR마다 `postgres:17` 서비스 잡이 돌고 실제 Actions 실행 success. 잡이 ① 앱 역할을 LOGIN 역할로 만들어 그 연결로 테스트 ② node-postgres 풀(최소 2연결)에서 커밋·롤백·오류 후 연결 재사용 시 `app.tenant_id`·`app.user_id`·`app.role` 누수 없음 ③ `session_user`가 슈퍼유저인 연결의 `SET ROLE`·`RESET ROLE` 복귀를 래퍼가 거부 ④ 서버 버전이 17임을 출력. 변이(정책 하나 삭제)를 넣으면 잡이 실패함을 1회 확인.
- **097**: 외부 오리진 참조(서드파티 스크립트·폰트·분석) 1건을 넣으면 CI 실패, CSP가 `script-src 'self'` 수준이며 `unsafe-inline`·`unsafe-eval` 없음(예외는 문서화), 빌드 산출물 전수 검사.
- **102b**: same-site 하위 도메인 iframe에서 IndexedDB 키가 상위 문서 저장소와 분리되어 영속되는지(Safari 탭·홈 화면 PWA·웹뷰)와 7일 후 유지 여부를 대상별 표로, 격리 오리진 채택 가부 근거. **103b**: Safari에서 서버 설정 refresh 쿠키의 실제 만료·갱신 동작 표와 015 TTL 권고.
- **004**: `pnpm lint`·`pnpm test`·`pnpm typecheck`가 빈 패키지에서도 통과, 경계 위반 import(예: `apps/web` → `apps/api` 직접 import) 하나를 넣으면 lint 실패, CI가 같은 명령 실행. 경계 규칙은 extensibility §8 R4 개정(`crypto-core`는 브라우저에서도 사용, API 프로세스는 평문 처리 금지)을 따른다.
- **011**: 테넌트 A 컨텍스트에서 B 행 SELECT/UPDATE/DELETE가 0행, 컨텍스트 미설정 시 동작 명시, 풀 연결 재사용 시 컨텍스트 누수 없음 테스트 통과, 래퍼 API 제안서(`RESULT.md`).
- **034**: 기기·웹뷰별 결과 표(키 유지/소실, PDF 50장 성공·시간·메모리, 저장/공유 성공, Auto Backup 후 키 부재), 실행 절차서. 결정(N32·N37) 후 확정.
- **005/006/005b**: 005·006은 reviewer 독립 재검증 PASS(스펙 v0.3 ↔ `tokens.json` 일치, 스펙 수기 대비값 불일치 8건 정정). 005b는 N33·N36 결정 후 확정(생성 사본 CI diff 또는 값 제거, typography rem 반영).
- **071b**: iPhone Safari·저사양 Android Chrome에서 한글 서브셋 청구서+첨부 50장 생성 성공 여부·소요 시간·메모리, 실패 시 원인(메모리/폰트 크기).
- **100~103**: 항목별 결론(가능/불가/조건부)과 1차 출처 링크. 결정하지 않음. 결과는 architect가 scope-draft §5에 반영.

### M1 — DB·테넌트·인증·감사 (트랙 A·B)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-010 | `packages/db` 골격(Drizzle, 마이그레이션 러너, M0 base·M1 key_infra) | coder | **환경 대기** | A | `packages/db/**` | 001, 003 |
| TASK-012 | M2 tenancy_auth: tenant·app_user·membership·assistant_assignment·invitation·platform_staff·support_access_grant·auth_session·password_reset_token·user_totp·mfa_recovery_code·feature_flag. **RLS 증분 적용**(schema §7 v0.5 규칙 1~4). **마이그레이션 `0002`**(D-028), 권한 부여 테이블 원칙(schema §4-0, D-026·D-027·D-030) | coder | **환경 대기** | A | `packages/db/**`(`0002_m2_tenancy_auth.sql`) | 010, 011 |
| TASK-036 | M2 키·토큰 테이블(**마이그레이션 `0003`**, D-028; sensitive_reentry 포함): **key_generation·device_key·device_enrollment·data_key·data_key_wrap·`enc_dek_id()`·refresh_token**(+ auth_session의 device_key FK). 상태 전이(key_generation 유예·폐기) 규칙·RLS. **`device_key`·`data_key_wrap`에 `alg` 컬럼**(예: ECDH P-256+HPKE base, X25519 추가 가능성, TASK-101 결과) | coder | **환경 대기** | A/D | `packages/db/**` | 012 |
| TASK-013 | M2a audit 스키마(해시 체인·**append 함수 v2**(D-032)·`hash_version`·불변 트리거·anchor) + outbox_event(E2) + role_permission/`role_can`(E3) | coder | **환경 대기** | A | `packages/db/**` | 036 |
| TASK-019 | `packages/shared`: zod 기반, 권한 상수, 코드값, 포트 인터페이스(`DeliveryPort`·`ObjectStore`·`Mailer`)와 Fake. `KeyProvider`는 D-024로 사용자 키 래핑에 쓰이지 않으므로 TOTP 비밀·백업 암호화 용도로 범위 축소 | coder | 착수 가능(lockfile 슬롯 1번) | B | `packages/shared/**` | 001, 004 |
| TASK-014 | `apps/api` 골격: Fastify 5, `/v1`, OpenAPI+파괴 변경 CI diff(E6), pino redact, health, 에러 규약, 플러그인 자리 | coder | 선행 대기(lockfile 슬롯, **TASK-004d 초록 게이트**) | B | `apps/api/**` 골격 | 001, 004, 019, **004d**(D-025 게이트) |
| TASK-015 | 인증: 이메일 가입·로그인·계정 복구(D-002a), TOTP 로그인 MFA 권장·선택(D-002b), **access JWT(클레임 `sub,sid,tid,dev,mfa_at,amr`, TTL 10분 [제안]) + refresh(14일·1회용 회전·재사용 탐지 시 계열 폐기·HttpOnly/Secure/SameSite 쿠키)**, TOTP 검증 시 `mfa_at` 갱신 토큰 재발급. **초대 수락 API**: `app.accept_invitation`(SQL 함수 자체는 `packages/db` 단일 소유 규칙에 따라 TASK-012 `0002`에서 생성)을 호출하는 유일한 활성화 경로(D-026) | coder | **환경 대기**(통합 테스트). 단위 코드는 014 후 작성 가능 | B | `apps/api/src/modules/auth/**`, `apps/api/src/plugins/auth/**` | 012, 036, 014, 019, 103(쿠키 구성 입력) |
| TASK-033 | **`mfa_at` 문지기 플러그인**: 민감 API 라우트 태그 → `now − mfa_at ≤ 5분` AND 토큰 `dev` = 요청한 래핑본 수신 기기일 때만 암호문·래핑 DEK 응답. 대상: 암호문·래핑본 조회, 기기 승인, 분실 선언, 전체값 반출. 시간 한도·적용 대상은 설정값 | coder | **환경 대기**(통합 테스트) | B/D | `apps/api/src/plugins/auth/gate/**` | 015, 036 |
| TASK-033b | **TOTP 필수 정책**(N25): 열람·전송·반출·기기 승인·분실 선언 시 TOTP 필수 여부, 미등록자 대체(비밀번호 재입력 → `mfa_at`)·조직 관리자 정책(C) | coder | **결정 대기(N25)** | B | `apps/api/src/plugins/auth/policy/**` | 033 |
| TASK-016 | 테넌트·멤버십·초대·RBAC(D-030: admin = 비민감 관리, 역할 변경 규칙, 대리 접속 정책값), `/v1/me/features`(E5) | coder | **환경 대기**(통합 테스트) | B | `apps/api/src/modules/{tenants,members,features}/**`, `apps/api/src/plugins/tenant/**` | 012, 013, 014, 019 |
| TASK-017 | 감사 로그 서비스(기록·체인 검증 CLI·열람 API) + 아웃박스 디스패처(pg-boss). 감사 이벤트에 `key_loss_declare/cancel`·`key_shred`·기기 등록·승인 포함(D-024 N31(d)) | coder | **환경 대기** | B | `apps/api/src/plugins/audit/**`, `apps/jobs/**` | 013, 014 |
| TASK-018 | 안전망 테스트 하니스(E8): 마이그레이션 0→최신+시드, **테넌트 격리 자동 수집**(매 마이그레이션 후, RLS 꺼진 `tenant_id` 테이블이면 실패), 상태 전이 표 테스트 틀 | debugger | **환경 대기** | A/P | `test/harness/**` | 012 |

done_when:
- **010**: 빈 DB에 M0·M1 적용, 재실행 시 변경 없음, 마이그레이션 번호·이름이 schema §7 순서와 일치, `bz_app`·`bz_crypto`·`bz_jobs` 역할 분리 확인, `bz_app`이 암호문을 SELECT할 수 없음을 확인하는 쿼리 통과. (N38 추천 A 전제: crypto-worker 프로세스는 없고 `bz_crypto`는 api 내 `modules/sensitive` 전용 풀이 쓴다. N38 미결.)
- **012**: 테이블마다 FORCE RLS+정책+열 단위 GRANT가 같은 마이그레이션에 있고 011 래퍼로 격리 테스트 통과, 개인 가입 시 1인 조직 테넌트 생성(D-001a). 2026-11-18 추가(#28 B1·B2·B3, D-026·D-027·D-030), 각 항목에 회귀 테스트:
  - `tenant_member_read`가 `membership.status='active'`만 본다: admin이 다른 테넌트 사용자를 invited로 넣어도 그 사용자의 email·phone·name 0행, `left` 멤버도 0행.
  - SECURITY DEFINER `app.accept_invitation`(search_path 고정, 초대 email = 본인, 미만료, `invitation.accepted_at` 기록)을 `0002`에 생성. `invited→active`는 `current_user='bz_owner'`(이 함수)일 때만 허용하는 BEFORE UPDATE 트리거. bz_app의 직접 `UPDATE … status='active'`는 거부. `joined_at`은 bz_app UPDATE GRANT에 없음.
  - `tenant_feature_flag`에 bz_app INSERT/UPDATE/DELETE GRANT·admin_write 정책 없음(admin이 `customer_rrn_storage`를 켜면 42501).
  - 역할 변경 트리거: owner 부여·회수는 소유권 이전 함수로만, 자기 행 role 변경 거부, admin은 planner/assistant 행만 변경, **마지막 활성 owner의 강등·이탈 거부**.
  - `support_access_grant` CHECK(24시간 상한, `approved_by <> staff_user_id`), 승인자가 해당 테넌트 active owner/admin인지 확인.
  - `self_read` 예외(본인 B 멤버십·B 테넌트 id·name)만 허용하는 격리 테스트(schema §4-2). invited·left 멤버십으로 세션 전환 불가 테스트(#28 T1). `prosecdef` 함수의 `search_path` 고정 불변식(#28 T2).
  - 마이그레이션 파일이 `0002`(이 TASK)와 `0003`(036)으로 나뉜다.
- **036**: 마이그레이션 `0003`이 `0002` 뒤에 적용되고 `auth_session.device_key_id` FK를 ALTER로 추가한다(D-028). `data_key_wrap`이 DEK×활성 기기 공개키당 1행임을 제약으로 보장, `key_generation` 전이 표 외 변경 거부, `enc_dek_id()`가 봉투에서 dek_id를 읽음(골든 벡터와 일치), 기기 폐기 시 해당 기기 래핑본만 삭제되고 DEK·암호문 유지, refresh 재사용 탐지용 계열 컬럼, `device_key.alg`·`data_key_wrap.alg` NOT NULL + 허용값 CHECK(알고리즘 추가가 마이그레이션 한 줄로 가능).
- **013**: 감사 행 변조 시 체인 검증이 위치를 지목, UPDATE·DELETE 트리거 거부, outbox 삽입이 같은 트랜잭션에서 롤백, `role_can` 단위 테스트. 2026-11-18 추가(D-032): `audit.append`가 해시 v2(`jsonb_build_array(2, …)::text`)와 `hash_version=2`로 기록, `chain_head` 초기값이 `decode(repeat('00',32),'hex')`(S1). **실제 PG 통합 테스트**: append 함수 전체로 기록한 행을 `packages/shared` 감사 엔진이 검증해 ok(PGlite + TASK-004d 잡), 칸 귀속을 바꾼(field↔purpose) 행은 hash_mismatch.
- **019**: build·typecheck 통과, 포트·Fake 타입 검사 통과, 벤더 SDK import 0건.
- **014**: 착수 전 TASK-004d 잡 초록(D-025). `GET /v1/health` 200, OpenAPI 생성·파괴 변경 diff, 요청 로그에서 `authorization`·쿠키·주민번호 패턴 마스킹(누출 테스트).
- **015**: 가입→로그인→access 만료→refresh 회전→이전 refresh 재사용 거부(계열 전체 폐기), 복구 토큰 1회·만료, TOTP 등록·검증·백업 코드·실패 횟수 제한, TOTP 검증 후 새 access의 `mfa_at`가 갱신됨. 초대 수락: 본인(초대 email 일치)만 `app.accept_invitation`으로 invited→active·`joined_at` 기록, 다른 사용자·만료 초대는 거부, 이 함수 외 경로의 활성화 0건(D-026).
- **033**: `mfa_at` 5분 초과 시 403(재인증 코드), 다른 기기(`dev` 불일치) 토큰으로 래핑본 요청 시 거부, 게이트 태그 누락 라우트를 찾는 목록 테스트(민감 라우트 전수).
- **016**: 테넌트 격리 404/403, assistant 역할이 암호문·래핑본을 받지 못함(상수 테스트), 초대 흐름, 플래그 노출. 2026-11-18 추가(D-030, #19):
  - admin 권한에 `key.loss_declare`·소유자 전용·민감 권한 없음.
  - `canChangeMemberRole` 거부 테스트: owner 부여·회수(이전 경로 외), 자기 역할 변경, admin의 planner/assistant 외 부여·대상.
  - 대리 접속: 24시간 초과·자기 승인·승인자가 owner/admin 아님 → 거부(엔진 + DB), 승인·사용이 감사 `support_access`로 기록.
  - 역할 출처(membership vs platform_staff) 구분, 현재 테넌트 membership에서 온 역할만 인가에 사용.
  - `/v1/me/features`는 읽기만, 플래그 쓰기 API 없음(D-027).
- **017**: 로그인·권한·기기·분실 선언이 감사에 기록되고 열람 범위 제한, 디스패처 재시도·멱등. 2026-11-18 추가(D-032, #23):
  - 검증 CLI가 `hash_version`별 정규화로 재계산.
  - 행은 `meta::text`와 `to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')||'Z'`로 읽음.
  - `start.prevHash`는 앵커에서만 가져옴.
  - `chain_head` 대조를 수행하고, 마지막 앵커 이후 끝 잘림은 탐지 공백(앵커 주기)임을 문서에 명시.
- **018**: RLS 누락 테이블 추가 시 실패, 전이 표 외 변경이 DB에서 거부됨.

### M2 — UI 기반 (트랙 C)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-020 | `apps/web` 골격: Vite+React, 라우터, Query·Zustand, API 클라이언트, PWA manifest·서비스워커, 로그인 화면 틀. **암호 모듈 경계**(키·복호화를 `platform/keystore`로 모듈화, 격리 오리진 전환 가능한 좁은 인터페이스) | coder | 선행 대기(lockfile 슬롯) | C | `apps/web/**` | 001, 004, 019 |
| TASK-021 | `packages/ui` L2 컴포넌트(Radix + CSS Modules, `data-*` variant) | coder | 선행 대기(lockfile 슬롯) | C | `packages/ui/**` | 001b, 004 |
| TASK-022 | 카탈로그 페이지 + 모바일 뷰포트·접근성 점검 | web-tester | 선행 대기 | C | `test/web/**` | 021 |
| TASK-023 | `apps/admin` 골격 | coder | 선행 대기 | C | `apps/admin/**` | 020, 021 |
| TASK-024 | 로그인·가입·TOTP·복구 화면 + 테넌트 전환 | coder | 선행 대기 | C | `apps/web/src/features/auth/**` | 015, 016, 020, 021 |

done_when: 020 — dev 구동·API 헬스 호출·PWA 설치성·오프라인 폴백, 번들 분석에서 `crypto-core`가 `platform/keystore` 경유로만 참조됨. 021 — variant가 `data-*`로 노출, 하드코딩 색·간격 lint 0건, 키보드·포커스, 카탈로그. 022 — 360·390·430px 점검 PASS, 콘솔 오류 0. 023 — 컴포넌트 재사용, 운영자 라우트 보호, 민감정보 영역 없음. 024 — 로그인 E2E, 오류 메시지가 계정 존재를 노출하지 않음, 세션 만료 처리.

### M-ENC — 키 관리·필드 암호화 (트랙 D, D-024 기준) — **2026-11-27 D-060으로 기준 대체**

> 완료된 TASK(030·031·032 등)는 이력이다. 남은 것: TASK-038 → **대체됨(SE-08a)**, TASK-039 → **대체됨(SE-00, 기능 폐지)**, TASK-085b → **대체됨(폐지, N30 종결)**, TASK-035 → **대체됨(SE-02)**, D053-M3a → **대체됨(SE-00, 기능 폐지 — 검증 대기 중단)**. 새 작업은 §2 끝 SE v2 트랙에서 한다.

'결정 대기'는 사용자 미결(N25·N29·N30·N31)에 묶인 것만 남겼다. 구조는 decisions D-024·scope-draft §5·schema v0.5를 따른다: 기기 키쌍(ECDH P-256, non-extractable) → DEK를 활성 기기 공개키마다 래핑 → 데이터 봉투(AAD `"bz1"|tenant_id|dek_id|field_type`), 복호화는 브라우저에서만. 알고리즘은 [제안]이며 TASK-101(X25519 조사) 결과에 따라 `alg` 값 추가 가능.

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-030 | **`packages/crypto-core`(브라우저·Node 공용 WebCrypto)**: 키쌍 생성(extractable:false), DEK 생성(쓰기 배치), DEK 다중 래핑·재래핑, 봉투 암복호화, AAD, 골든 벡터. **[제안] ECDH P-256 + HPKE base 모드**(후보 라이브러리 `@hpke/core` 또는 `hpke`, **RFC 9180 테스트 벡터 골든 테스트**), 래핑본·키에 **`alg` 필드**(TASK-101 결과로 X25519 추가 여지) | coder | 착수 가능(lockfile 슬롯 2번, 019 다음) | D | `packages/crypto-core/**` | 001, 004 |
| TASK-032 | 암호 포트(`encryptFields`(쓰기 배치 단위, D-013)/`decryptField`/`rewrapDek`)와 **인메모리 키스토어(테스트용 진짜 암호, 평문 통과 아님)** — 트랙 E·F가 실 키 없이 테스트. **D-035 위치 A**: 포트 타입·필드 유형 id 표는 shared `crypto-ports` 하위 경로, 구현은 crypto-core (PR #16) | coder | 선행 대기 | D | `packages/shared/src/crypto-ports/**`(+ shared `package.json` `exports`의 `./crypto-ports` 항목: 공유 파일), `packages/crypto-core/src/field-crypto.ts`·`keystore*`·`test/**`, `tooling/eslint/**`(배럴 import 금지 규칙) | 019, 030 |
| TASK-031 | **브라우저 키스토어**(`apps/web/src/platform/keystore`): 기기 키쌍 생성·IndexedDB 보관, 로컬 유실 감지(IndexedDB 소실 vs localStorage 기록), 공개키 서버 등록 호출, 메모리 DEK 캐시(10분 무활동·탭 숨김 시 폐기 [제안]) | coder | 선행 대기 | D | `apps/web/src/platform/keystore/**` | 030, 020, 002(부분) |
| TASK-038 | **기기 등록·승인**: 새 기기 '대기' 등록 → 기존 기기가 TOTP step-up 후 QR/6자리 코드·공개키 지문 확인 → 자기 래핑본 풀어 새 기기 공개키로 재래핑(브라우저 배치·재개 가능), 기기 상한 3대 [제안], 기기 폐기. N29 A 잠정 기준 | coder | **결정 대기(N29, 승인 시 TOTP 필수는 N25)** | D | `apps/web/src/platform/keystore/enroll/**`, `apps/api/src/modules/devices/**` | 031, 033, 036 |
| TASK-039 | **분실 선언·덮어쓰기**: 선언 인증(TOTP+이메일 링크 확인), 24시간 유예·취소, 새 key_generation, 옛 DEK·암호문 crypto-shred 잡, 지연 재입력 표시(`sensitive_reentry`), 진행 중 청구 처리(민감 필드 비움·draft 복귀·열린 비대면 링크 폐기), 감사 `key_loss_declare/cancel`·`key_shred` | coder | **결정 대기(N31 추천안은 잠정 기준)** | D | `apps/api/src/modules/key-loss/**`, `apps/jobs/src/shred/**`, `apps/web/src/features/key-loss/**` | 031, 033, 036, 017 |
| TASK-085b | 조직 에스크로 키(조직 테넌트 옵션, 기본 off, 관리자 기기 2대·2인 승인). MVP는 없음(A)이며 스키마 ENUM 확장만 허용 | coder | **결정 대기(N30)** | D | 미정 | N30 |
| TASK-035 | 암호화 **반박 검토**: 키 계층·AAD·래핑 재사용·XSS로 인한 키 사용·세션 탈취(`mfa_at` 우회)·기기 분실·승인 흐름 위조·덮어쓰기 악용(비밀번호+TOTP 동시 탈취로 데이터 파괴)·웹 코드 공급망 | code-reviewer(별도 워커) | 선행 대기 | D | `review/**` | 030, 031, 033, 038 |
| (번호 미부여) D053-M3a | **증인 재래핑**(D-055 M3 범위 재검토 M1, 교차 쓰레기 래핑본 교착 해소): 같은 등록에서 증인 기기가 자기가 열 수 있는 키를 새 기기 공개키로 재래핑해 제출한다. 증인 c(필드 253)로 게이트하고, 증인 쪽에서도 사람이 새 기기 지문을 대조한다(서버 공개키 바꿔치기 방지). 폐기 안내는 최후 수단으로 — D-055 보완 3, 마이그레이션 0026, `code/D053-M3a.md` | coder | 검증 대기 | D | `back/db/migrations/**`(새 번호), `back/api/src/modules/devices/enrollment.ts`, `front/web/src/features/devices/**`, `front/web/src/platform/keystore/enroll/**` | D-055, 0025 |

done_when:
- **030**: RFC 9180 벡터로 HPKE base(P-256) 구현 검증, `alg` 값이 모르는 값이면 명시적 실패, 고정 입력의 골든 벡터 통과(형식 버전 병행 대비), 같은 봉투를 Node 22와 Chromium(WebCrypto)에서 모두 복호화, AAD(tenant·dek·field_type) 하나라도 다르면 복호화 실패, 개인키 export 시도가 거부되고 API 타입에 개인키 바이트가 노출되지 않음, DEK 재래핑 후 본문 재암호화 없이 새 기기가 복호화, 평문이 예외 메시지·로그에 안 나옴, 쓰기 배치 DEK 재사용 상한.
- **032**: 인메모리 구현을 실 구현으로 바꿔도 호출부 변경 없음(타입 테스트), 인메모리 구현도 실제 봉투 형식을 생성. 2026-11-18 추가(D-035, #16):
  - crypto-core가 `@bozone/shared/crypto-ports`만 import하고 `@bozone/shared` 배럴 import를 넣으면 lint 실패.
  - extensibility §8 그래프와 일치.
  - DEK 폐기 호출 테스트(encrypt·decrypt·예외 경로, #16 N1)와 dek_id 사전 거부 구분 테스트(N2).
- **031**: 새로고침·브라우저 재시작 후 같은 키로 복호화, IndexedDB만 지워진 경우 유실 감지 이벤트 발생, export 불가 속성 확인, 메모리 DEK가 폐기 조건에서 사라짐. 실기기 확장은 TASK-002b 결과로 보강. 2026-11-18 추가(#16 N3·N5):
  - `createMemoryKeystore`는 `@bozone/crypto-core/testing` 하위 경로로만 노출하거나, `apps/web/src`(테스트 제외)에서 import하면 lint 실패.
  - 실 키스토어 오류 메시지에 키 정보가 없음(테스트).
  - DEK 캐시는 `FieldCryptoOptions` 주입점으로 넣고, 호출부 포트는 바꾸지 않음.
- **038/039**: 결정 후 확정. 최소 조건: 기기 추가 후 새 기기에서만 새 데이터 복호화 가능·옛 기기 폐기 후 복호화 불가, 분실 선언→유예 취소 시 데이터 무손실, 유예 종료 후 옛 암호문 복호화 불가·서버에 평문 잔존 없음, 모든 단계가 감사에 남음.
- **033b/085b**: 결정(N25/N30) 후 확정. 033b는 선택지 A/B/C별 테스트 틀을 둘 수 있도록 정책 인터페이스만 먼저 합의.
- **035**: 시나리오별 판정과 근거. 이전 단계 PASS에 동조하지 않음. 웹 코드 공급망 한계에 대한 절차 통제(TASK-099) 존재 여부 확인.

### M3 — 고객 도메인 (트랙 E)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-040 | M3 customers 마이그레이션 + RLS(증분) | coder | **환경 대기** | A | `packages/db/**` | 013, 018 |
| TASK-041 | 고객 CRUD·검색 API(비민감 필드; 암호화 필드는 **서버가 암호문을 받아 저장만**, 평문 처리 경로 없음) | coder | 선행 대기(환경) | E | `apps/api/src/modules/customers/**` | 040, 016, 032 |
| TASK-042 | 고객 화면(목록·검색·등록·상세·수정). 민감 필드는 브라우저에서 암호화 후 전송 | coder | 선행 대기 | E | `apps/web/src/features/customers/**` | 041, 021, 024, 032 |
| TASK-043 | 가족·관계(F03) | coder | 선행 대기 | E | `…/customers/relations/**` | 041, 042 |
| TASK-044 | 동의·청구 대리 위임 기록(F06) | coder | 선행 대기 | E | `apps/api/src/modules/consents/**`, `apps/web/src/features/consents/**` | 041, 042 |
| TASK-045 | 엑셀 일괄 등록(F04): **브라우저에서 파싱·암호화**(민감 열), 양식·검증 리포트·중복 판정 | coder | 선행 대기 | E | `…/customers/import/**` | 041, 046 |
| TASK-046 | 주민번호·계좌 **실 암호화 연결**: 브라우저 암호화·복호화(`mfa_at` 게이트 경유), 마스킹 표시(앞6+뒤1) 유지 | coder | 선행 대기(lockfile 무관) | E/D | `apps/web/src/features/customers/sensitive/**`, `apps/api/src/modules/customers/**` | 030, 031, 033, 041 |
| TASK-046b | 고객 DB 주민번호 상시 저장 **활성화**(기능 플래그) | coder | **결정 대기(N1)** | E | 플래그 설정 | 046 |
| TASK-047 | 보험내역 수동 등록(F05) + 증권 파일(브라우저 암호화 업로드) | coder | 선행 대기 | E | `…/policies/**` | 041, 052, 046 |
| TASK-048 | M3 web-tester 실점검 + 격리·권한 회귀 | web-tester | 선행 대기 | E | `test/web/customers/**` | 042~045 |

done_when: **040** 격리·마이그레이션 테스트, 중복 인덱스, N1 가드(주민번호 컬럼 활성 플래그 기본 off). **041** 격리·assistant 권한, 서버 코드에서 평문 암호화 필드를 다루는 경로가 없음(코드 검색·테스트), 검색 성능 기준은 Master가 정함. **042** 모바일 뷰포트 등록→검색→수정 E2E. **043/044** 관계·동의 버전·증빙 저장, 위임 기록이 청구 생성에서 참조됨. 044 추가(N42 법률 검토 대기): 호출처에서 `requireCurrentVersion`과 `expiresAt` 처리를 **명시 설정**(엔진 기본값에 기대지 않음, 설정값을 테스트로 고정). N42 답 후 기본값·보유기간 필수화 확정. **045** 100행 행별 오류 리포트·멱등, 서버에 평문 미전송(네트워크 점검). **046** DB `SELECT`로 평문이 보이지 않음, `mfa_at` 만료 시 복호화 요청이 거부되고 재인증 후 성공, 마스킹 표시 유지. **046b** 결정 후. **047** 계약 CRUD, 증권 파일이 암호문, 다운로드 감사. **048** PASS, 콘솔 오류 0.

### M4 — 보험사·양식 데이터 (트랙 H)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-050 | `data/` 시드 zod 스키마 + 검증 CLI(E4·D-017) | coder | 선행 대기(lockfile 슬롯 4번) | H | `tooling/seed-validate/**`, `data/schema/**` | 004, 019 |
| TASK-051 | 보험사 마스터·청구 양식 수집(손해 → 생명 → 펫 → 배상책임) | researcher | **손해보험 14곳 완료**(커밋 916b379·팩스 4곳 8d603ff; 생명·펫·배상책임 남음, 사용자 bocare 로그인) | H | `data/insurers/**`, `data/claim-forms/**`, `info/blockers.md` | 050 |
| TASK-052 | M4 insurers_policies 마이그레이션 + `data/` import 잡 | coder | **환경 대기** | A/H | `packages/db/**`, `apps/jobs/src/import/**` | 040, 050 |
| TASK-053 | 운영자 콘솔 조회·팩스번호 수정 | coder | 선행 대기 | C/H | `apps/admin/src/features/insurers/**`, `apps/api/src/modules/insurers/**` | 023, 052 |

done_when: **050** 잘못된 시드를 파일·필드 단위로 지목, CI 실행, `schemaVersion` 누락 실패. **051** 업권별 커버리지 표(보험사 수·팩스번호·양식·좌표), 050 CLI 통과, 막힘은 `info/blockers.md`. **052** import 재실행 멱등, 게시 후 수정은 새 버전으로만. **053** 조회·팩스번호 수정·감사.

### M5 — 청구 위자드 V2 (트랙 F)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-060 | 템플릿 엔진(zod, `schemaVersion`, 검증, 렌더 모델) + 손해보험 템플릿 1종 | coder | 선행 대기 | F | `packages/shared/src/templates/**`, `data/claim-forms/**`(손해 1종) | 019, 050 |
| TASK-061 | M5 claims 마이그레이션(전이 표·트리거, 최대 3사) + RLS | coder | **환경 대기** | A | `packages/db/**` | 052 |
| TASK-062 | 청구 API(생성·수정·대상 추가·상태 전이·재청구 A03) | coder | 선행 대기(환경) | F | `apps/api/src/modules/claims/**` | 060, 061, 041 |
| TASK-063 | 청구 위자드 UI(렌더, 고객 자동 채움 F09: 브라우저에서 복호화해 채움, 최대 3사) | coder | 선행 대기 | F | `apps/web/src/features/claims/**` | 060, 062, 042, 046, 021 |
| TASK-064 | 대면 서명 + 서명 감사정보(F10) | coder | 선행 대기 | F | `…/claims/signature/**` | 062, 063 |
| TASK-065 | 첨부(F11): 이미지/PDF→이미지, 50장, 순서, 원본/스캔, **브라우저에서 업로드 전 암호화** | coder | 선행 대기 | F/D | `…/claims/attachments/**` | 062, 030, 031 |
| TASK-066 | 생명·펫·배상책임 템플릿 추가(순차) | coder | 선행 대기(N7 순서 가정, 양식 데이터 051 의존) | F | `data/claim-forms/**`, `packages/shared/src/templates/**` | 060, 051 |
| TASK-067 | 청구내역(F15) 목록·상세·메모·지급금액·soft 삭제, 3탭 | coder | 선행 대기 | F | `…/claim-history/**` | 062, 070 |
| TASK-068 | M5 web-tester 위자드 전체 흐름 | web-tester | 선행 대기 | F | `test/web/claims/**` | 063, 064, 067 |

done_when: **060** 게시 후 수정 거부, 템플릿 데이터만 추가해 새 업권 렌더. **061** 전이 표 테스트, 4번째 대상 거부, RLS 격리. **062** 생성→대상 추가→서명 요청→상태 이동, 재청구가 서명·전달 이력은 복제 안 함, **서명 commitment가 민감 필드 변경 시 불일치로 재서명 요구**(N31 (c) 대비 인터페이스). **063** 자동 채움·필드 단위 검증 오류·모바일 PASS. 미성년 판정이 '미정'(생년월일 없음·미래·사고일 형식 불량 등)이면 위자드가 알리고 법정대리인 서명 여부를 사용자가 고르게 함(값 없음 = 비필수로 조용히 넘어가지 않음). 판정 기준일은 N43(법률 검토 대기) 결정을 따르며 설정 한 곳에서 바뀜. **064** 서명 이미지·감사정보 저장·수정 불가. **065** 51장째 거부, 순서 변경, 서버·DB에 원본 바이트 없음(암호문만), 실패 시 임시 파일 잔존 없음. **066** 4종 샘플 렌더(미수집 업권은 '데이터 대기' 표기). **067** 3탭, soft 삭제 감사. **068** 시작→서명→저장→내역 E2E PASS.

### M6 — 문서·전달 (트랙 G)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-070 | `DeliveryPort` 실체화 + Fake + `claim_transmission` 일반화(M7 마이그레이션) + 아웃박스 소비 | coder | 선행 대기(DB 부분 환경 대기) | G | `packages/shared/src/ports/delivery/**`, `apps/api/src/modules/delivery/**`, `packages/db/**`(마이그레이션만) | 061, 013, 019 |
| TASK-078 | **`packages/pdf`**: pdf-lib+fontkit 한글 서브셋 **우회 패치 고정**(patch-package 또는 포크 고정), 오버레이 엔진, **렌더 비교 회귀 테스트**(golden). 브라우저·Node 겸용이라 N28 결정과 무관하게 착수 가능 | coder | 선행 대기(lockfile 슬롯 3번) | G | `packages/pdf/**` | 071, 004 |
| TASK-072 | 청구 PDF 조립(청구서+동의서+위임+첨부 병합), 브라우저에서 복호화한 값으로 생성(N28 A 가정 시 `apps/web/src/features/claims/pdf/**`, B면 서버 `apps/api/src/modules/sensitive/**`로 변경) | coder | **결정 대기(N28)** | G | A 가정: `apps/web/src/features/claims/pdf/**`; B: `apps/api/src/modules/sensitive/**`(N38 전제) | 078, 062, 065, 031, 066 |
| TASK-074 | **변형 0 채널(수동 발송)**: 브라우저가 만든 PDF를 설계사가 내려받아·공유해 직접 발송, 전달 상태 수기 입력, 웹뷰는 공유 브릿지(TASK-034 결과) | coder | **결정 대기(N28, N19)** | G | `apps/web/src/features/claims/delivery/**`, `apps/api/src/modules/delivery/adapters/manual/**` | 070, 072 |
| TASK-073 | 전달 채널 실 어댑터(벤더 팩스 / 대행자 인계(문서 DEK를 대행자 기기 공개키로 추가 래핑 `data_key_grant`) / 대안) | coder | **결정 대기(N19)** | G | `apps/api/src/modules/delivery/adapters/**`; 서버가 평문을 다루는 경로(N19 (1) 벤더 팩스)는 `apps/api/src/modules/sensitive/**`(N38 전제) | 070, 072 |
| TASK-075 | 비대면 서명 링크(F16): 1회성 토큰·만료·2차 확인·시도 제한, **고객 페이지가 설계사 활성 기기 공개키로 브라우저에서 암호화해 제출**(서버는 평문 불가) | coder | 선행 대기 | G | `apps/api/src/modules/signing-links/**`, `apps/web/src/features/public-sign/**` | 062, 064, 070, 030 |
| TASK-076 | 거래성 문자/알림톡(F17) 어댑터+발신번호 | coder | **결정 대기(N35)** | G | `…/delivery/adapters/sms/**` | 070 |
| TASK-077 | 일괄 전송(A08)·청구내역 엑셀(A05, 마스킹 기본)·고객별 이력(A07) | coder | 선행 대기 | G | `apps/api/src/modules/claims/**`, `apps/web/src/features/claim-history/**` | 067, 074 |
| (번호 미부여) D053-T2-4F | **운영 청구서 글꼴 배포**(D-053 T2-4 검토 L6): Noto Sans KR **정적 TrueType(glyf)** 1벌(OFL 1.1, 출처·버전·sha256 고정)을 배포 산출물 `/fonts/claim-ko.ttf`(같은 출처, CSP `connect-src 'self'`)에 넣는다. CFF OTF는 front/pdf fontkit 패치가 TypeError(`_addGlyph`)라 불가. 저장소에 폰트를 커밋할지·빌드 시 내려받을지·캐시 정책은 이 TASK에서 정한다. 글꼴이 바뀌면 같은 입력의 `pdfSha256`도 바뀐다(결정성 기준 갱신) | devops | 선행 대기 | G | `infra/**`·배포 설정, `front/web/public/fonts/**`(채택 시) | D-053 T2-4, 071b |

done_when: **070** 도메인에 벤더 SDK import 0건, Fake로 제출→완료 통합 테스트, 어댑터 계약 테스트 틀. **078** golden 렌더 비교 통과(Node·브라우저 바이트 동일), 패치 없는 의존성으로 되돌리면 테스트가 실패, 50장 병합 측정 기록. **072** golden PDF, 평문이 서버·로그로 가지 않음(네트워크 점검), 대용량 메모리 상한 — 결정 후 확정. **074** 다운로드·상태 수기 입력·감사(내보내기 이벤트 기록). **073/076** 070 계약 테스트 통과, 결정 후 세부. **075** 만료·재사용·시도 초과 거부, 2차 확인 실패 시 정보 미노출, 토큰이 URL 로그에 안 남음, 서버·DB에 평문 없음, 보안 반박 검토. 2026-11-18 추가(D-031, #18 T1~T3):
  - (T1) 2차 확인 결과 저장은 조건부 `UPDATE … WHERE id=$id AND attempts=$prev AND status='opened'`(0행이면 재조회·재검증). 동시 요청 N개로 1회 시도에 N번 추측할 수 없음을 통합 테스트로 고정.
  - (T2) 새 링크 생성 전 같은 트랜잭션에서 같은 청구의 시간 만료 `pending/opened` 행을 `expired`로 갱신. 만료 후 새 링크 생성이 `sigreq_one_open`에 막히지 않음.
  - 시도 한도에 도달시킨 실패 시도의 UPDATE에서 `status='locked'`로 바꾼다. 남은 행은 생성 전 갱신에서 `locked`로 바꾼다. locked 행은 정답이어도 거부되고 재발송도 불가.
  - 2차 확인 통과 시 `verified_at` 기록. 재발송(`token_hash` 교체) UPDATE에서 `verified_at=NULL`. 제출은 `verified_at` 있음 + 토큰 일치 + `opened`일 때만 허용(DB CHECK 포함). `locked_until` 칼럼 없음.
  - (T3) 고객 페이지 경로에 IP·토큰 단위 레이트 리밋. **077** 해제 한 번(`mfa_at` 유효 구간)으로 여러 건 처리.

### M7 — 과금·운영·수명주기

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-080 | 사용량 계량(원가 분석용) | coder | **환경 대기** | B | `apps/api/src/modules/usage/**`, `packages/db/**` | 070 |
| TASK-081 | 운영자 콘솔: 테넌트·요금제·사용량 조회, 마스킹 외 표시 불가 | coder | 선행 대기 | C | `apps/admin/src/features/{tenants,usage}/**`, `apps/api/src/modules/admin/**` | 023, 080, 016 |
| TASK-082 | 요금제 한도·개인 월 구독 PG·조직 계약형 | coder | **결정 대기(N6 잔여, N27)** | B | `apps/api/src/modules/billing/**` | 080 |
| TASK-083 | 약관·처리방침·위탁 동의 버전(S07). 대외 표기 문구에 "키 분실 시 민감정보 복구 불가"·웹 코드 공급망 한계 포함 항목 | coder | 선행 대기 | B/C | `apps/api/src/modules/legal/**`, `apps/web/src/features/legal/**` | 016, 024 |
| TASK-084 | 해지·반출·파기(S08): **반출은 본인 기기 브라우저에서 생성**, 유예 후 파기는 crypto-shred(분실 선언과 같은 잡 재사용) | coder | **결정 대기(N41 법률 검토, 확정 전 착수 금지)**, 선행 대기(039의 shred 잡과 연동, 정책 세부는 N31) | B/D | `apps/jobs/src/retention/**`, `apps/api/src/modules/tenants/exit/**` | 031, 016, 039 |
| TASK-085 | 개인→조직 이관(N26 B/C; 암호문 복사 불가, 브라우저에서 복호화→재암호화) | coder | **결정 대기(N26, MVP는 이관 없음 가정)** | E/D | 미정 | N26 |

done_when: **080** 어댑터 호출마다 계량(Fake도), 중복 집계 없음. 2026-11-18 추가(D-034, #24):
  - 멱등 키는 `fax:<tenant>:<번호>`·`fax-refund:<tenant>:<번호>`. 두 테넌트가 같은 접수번호를 써도 둘 다 저장됨.
  - 빈·공백 ID(`receiptNo`·`dispatchId`·`jobId`)는 `missing_key`로 거부.
  - 환불 period가 원 전달 period와 다르면 conflict. 환불 병합에서 테넌트 일치 분기 테스트.
  - 한도 미설정 = 무제한·초과 0원. 한도 값이 `invalid`이면 로그·알림 발생(테스트). **081** operator의 복호화·암호문 접근 거부(권한 테스트), 응답에 마스킹 외 값 없음. **082·085** 결정 후. 082는 N6 잔여 결정 전까지: invoice는 `draft`로만 생성되고 `issued` 전이(발행) 경로가 없음(API·잡 모두, 테스트). 청구서 입력의 정수 원·0 이상 검증, 단가 numeric 규칙(#24 비차단 4). **083** 버전별 동의·재동의. **084** 반출 파일이 브라우저에서 만들어짐(서버 평문 없음), 파기 후 복호화 불가, 백업 잔존 정책 확인. **N41(legal hold·보관 기간·기산일, 법률 검토 대기) 확정 전 착수 금지.** 확정 후: hold 중인 청구·테넌트·고객은 파기 후보에서 제외(사유 `legal_hold`), hold 중 테넌트 파기 완료 거부.

### M8 — 배포 (트랙 I, N34 반영)

S2 기본안은 **Lightsail 인스턴스 4GB + docker compose(caddy·api·jobs·PG 동거, 약 $29~35/월)**로 바뀌는 제안(N34, 사용자 승인 대기). 컨테이너 서비스는 영속 볼륨이 없어 PG 동거 불가(`info/2026-11-11_lightsail-checks.md`). D-024로 서버 복호화·PDF 렌더가 없어져 `crypto-worker`는 **제거하고 api 내 `modules/sensitive`로 축소하는 제안(N38, 추천 A, 사용자 승인 대기)**이다. compose.prod에 crypto 서비스는 없다.

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-090 | 앱 Dockerfile(같은 이미지, **엔트리포인트는 api·jobs 2개**) + `compose.prod.yml`(S1, **crypto 서비스 없음**; N34·N38 전제, 확정 전 구현 금지) | devops | **환경 대기** | I | `infra/docker/**` | 014, 017, 020, 핵심 흐름 E2E |
| TASK-092 | 백업·복구 runbook + 복구 훈련 1회(DB5·6). 인스턴스 스냅샷·`pg_dump` 비교는 N34 후 | devops | **환경 대기** | I | `infra/runbooks/**` | 090 |
| TASK-093 | S2 배포: **Lightsail 인스턴스 + compose**(N34 A 가정), 시크릿·KMS(TOTP 비밀·백업 암호화 용도만)·CORS·도메인(`app.`·`admin.`·`api.`)·caddy TLS. **서버 메모리 하드닝(tmpfs·스왑 검증)은 N28 B/C 또는 N19 (1) 채택 시에만 필수**(그 외 선택) | devops | **결정 대기(N34, N21, N22, 도메인)** | I | `infra/aws/**`, `infra/docker/**` | 090, 092, 103 |
| TASK-094 | Vercel 설정(web·admin) + 보안 헤더(CSP·HSTS) + **Trusted Types·SRI 검토**(P-7 결과) | devops | 선행 대기 | I | `apps/web/vercel.json`, `apps/admin/vercel.json` | 020, 102 |
| TASK-095 | Expo 셸(`apps/mobile`): 웹뷰·푸시·딥링크·권한·**공유 브릿지**만 | coder | **결정 대기(N32, N37 → TASK-034 결과, N20)** | I | `apps/mobile/**` | 034, 093 |
| TASK-096 | 배포 문서·API 명세(`docs/`) | doc | **1차 완료**(커밋 188f0af 77 operation, 드리프트 검사 55abdee·10eec44, 마일스톤마다 갱신) | I | `docs/**` | 각 마일스톤 |
| TASK-099 | **웹 코드 공급망 절차 통제**(D-024 한계): 배포 2인 승인·배포 감사·SRI/CSP 정책·의존성 고정, 격리 오리진(`vault.<도메인>`) 채택 여부 판단 자료 | devops | 선행 대기(102, 094 이후) | I | `infra/runbooks/**`, `docs/infra/**` | 094, 102 |

done_when: **090** 로컬에서 prod 구성으로 핵심 흐름 E2E, 이미지에 시크릿 없음, 엔트리포인트 api·jobs 2개만 존재하고 compose에 crypto 서비스 없음(N38 결정 후 확정). **092** 백업→빈 DB 복구→일치 검증 1회 실행·기록. **093** 복구 훈련 통과, CORS가 `app.`·`admin.`만 허용, 시크릿 커밋 0건, 루트 도메인 불변 원칙 문서화, 결정 후 확정. **094** 헤더 점검 PASS, 프리뷰가 스테이징 API만 사용. **095** 웹뷰 키 유지(TASK-034)·공유 브릿지 동작, AASA·assetlinks 게시. **096** 코드·schema와 불일치 0건. **099** 배포 승인 절차 문서와 CI 게이트, 감사 기록 확인.

### REFACTOR — front/back 분리·컨테이너화·오픈 트랙 (2026-11-20, `REFACTOR_PLAN.md` v0.6)

결정 D-037~D-048(순서 J2, K2, 같은 저장소, B4, RTK, API 계약·같은 출처·Lightsail+compose·data CLI·tsup·S3·SMTP)을 전제로 한다. **실행 순서: P0 → P1 → P4 → P5 → P6(오픈) → P2 → P3**(D-037). 여기에는 P0·P1·P4 TASK와 스테이징 TASK(R55~R57)를 등록한다. P2·P3·P5·P6 TASK(R20~R65 중 미등록분)는 상세가 `REFACTOR_PLAN.md` §5에 있고, 해당 단계 착수 전에 이 절로 옮긴다. 리팩터링 TASK는 **동작을 바꾸지 않는다**(OpenAPI 스냅샷 diff 0, 기존 테스트 단언 변경 0, 특성화 테스트 통과, 핸들러별 tx 불변). 흐름은 AGENTS §8, 공유 파일(루트 package.json·lockfile·pnpm-workspace.yaml·eslint·vitest 설정·CI·`packages/shared/src/index.ts`)을 건드리는 TASK는 직렬이다.

| ID | 제목 | 담당(모델) | status | 파일 영역 | 선행 |
|---|---|---|---|---|---|
| R01 | 작업 트리 정리(미커밋 3건 처리, `refactor/`·`REFACTOR_*.md`·`key-lifecycle.md` 커밋) | Master | **완료**(커밋 f351530·3ee4f99, main push 완료 2026-11-20). 남은 미커밋은 사용자 파일 2건(`.github/pull_request_template.md`, `key-lifecycle.md`)뿐이며 사용자 결정 대기 | 해당 파일 | - |
| R02 | 기준선 기록: 검사·CI 결과, 테스트 수, OpenAPI 해시, 엔드포인트별 커버 표, 핸들러별 tx 개수·풀·순서 표, `pg-real.test.ts` 실행 조건 | debugger(sonnet) | **완료**(커밋 711b67b) | `refactor/baseline.md` | R01 |
| R02b | 특성화 테스트: 커버가 없거나 부족한 엔드포인트의 상태·오류 코드·audit 행·tx 원자성 추가(1차 대상은 오픈 경로 전부) | debugger(sonnet), 모듈별 2개까지 병렬 | **완료**(커밋 f7fe3bf·1f33c5c, 권고 보강 5f88390) | `apps/api/test/characterize/<기능>.test.ts`(R10 이후 `back/api/test/modules/<기능>/characterize.test.ts`) | R02 |
| R03a | #17(동의 `grantedAt > now`)·#19(`canChangeMemberRole`) 수정(D-038 K2) | coder(#19 rbac는 opus), 판정 code-reviewer(opus) | **완료**(커밋 54527cc, `review/R03a_review.md` PASS, 2026-11-20). 비차단 지적 4건은 R66·R12·R67로 이어짐 | `packages/shared/src/{consents,rbac}/**`, `apps/api/src/modules/tenants/**`, `apps/web/src/features/org/**` | R01 |
| R03b | #14·#16·#6·#9 재확인 | code-reviewer(sonnet) | **완료**(`review/R03b_recheck.md`, 2026-11-20) | `review/R03b_recheck.md` | R01 |
| R03c | 미연결 모듈 결함 처리 방침(수정 또는 incubating 격리) | Master | **완료**(커밋 25f90c3, 후속 R03d f85424a·R03e 995c272) | `refactor/defects.md` | R03b |
| R04 | 동결 창 공지·합의(F1 1일, F2 2~3일) | Master | **완료**(2026-11-20 사용자가 협업자에게 전달). **잔여**: 협업자 미push 작업 목록 수집과 lockfile 재생성 절차 재공지는 **동결 창 직전에 확인**(R10 착수 조건) | `refactor/freeze.md`는 만들지 않고 D-037 영향·REFACTOR_PROCESS 로그에 남김 | - |
| R05 | 결정 기록(D-037~D-041, N44~N51), D-012·N34·D-015 개정 표기, PLAN v0.5 | architect | **완료**(2026-11-20). SPECS 47·60행(Vercel 선택 사항) 개정안은 Master 영역이고 (e)(N46) 결정 후 반영 | `plan/decisions.md`, `REFACTOR_PLAN.md` | 사용자 답변 |
| R10 | **이동 + 경계 lint 갱신을 한 커밋으로**: `git mv`로 `front/*`·`back/*`·`packages/*` 재배치, 워크스페이스·vitest·scripts·CI·`tooling/seed-validate`·eslint·`.prettierignore`·`boundaries.mjs`(예약 이름 `front/admin`·`front/mobile`) 갱신. **TASK-097 반영: `.github/workflows/ci.yml`의 csp-check 단계와 `front/web/security-headers.json` 경로(`vite.config.ts` 포함)를 함께 옮긴다** | coder(sonnet) | **완료**(Master 보고 기준, 이후 문서 경로 정정 커밋 b4dc880) | 이동 대상, 루트 설정, `tooling/eslint/**`, CI | R02b, R03a, R03b, R04 |
| R11a | `ARCHITECTURE.md` + `tooling/templates/**`(모듈·feature·engine 골격, feature `api.ts`는 RTK Query 형태) | architect(sonnet) | **완료**(2026-11-21. 템플릿 engine 골든 테스트 위치 정정 `test/<name>/` 반영) | `ARCHITECTURE.md`, `tooling/templates/**` | R10 |
| R11b | 앱 내부·engine 경계 lint A1~A7, `public-face.mjs`, `legacy-allowlist.mjs`(상한 테스트) | coder(sonnet), 검토 code-reviewer(sonnet) | **완료**(커밋 0013592, 우회 차단 보강 R12o-2 ba38cde) | `tooling/eslint/**`, `eslint.config.mjs` | R10 |
| R12o | `.old` 표식·검사 제외·old-guard: 쓰지 않는 문서 4개·PoC 10개를 참조 전용으로 격리(ARCHITECTURE §9) | coder | **완료**(커밋 9beefe0, 우회 차단 보강 R12o-2 ba38cde) | `tooling/old-guard/**`, `.old` 표식 경로 | R10 |
| R12 | `packages/shared`에 `test` 스크립트 추가(지금은 `pnpm --filter @bozone/shared test`가 테스트 0건으로 통과). `packages/*/CLAUDE.md`의 테스트 실행 안내도 맞춘다. R03a 지적 4번. R10 done_when ⑤(테스트 수 기준선 동일)를 깨지 않도록 **R10 뒤 별도 TASK**로 둔다(R10은 동작·테스트 불변 이동 커밋) | coder(haiku) | **완료**(커밋 53ceafd, shared 25 files 563 passed) | `packages/shared/package.json`, `packages/*/CLAUDE.md` | R10 |
| R13 | SW denylist `/v1`, `front/web/README.md` 갱신 | coder(haiku) | **완료**(커밋 2506204) | `front/web/vite.config.ts`, README | R10 |
| R14 | CI 잡 분리(verify-common·verify-front·verify-back·db-postgres), `branch-name` 제거. **verify-front는 csp-check 단계(TASK-097)를 유지한다** | devops(sonnet) | **완료**(커밋 54e42b6) | `.github/workflows/ci.yml`, `docs/infra/ci-policy.md` | R10 |
| R66 | **동의 기록 정정 절차**(R03a 지적 1번): R03a 이후 미래 시각(`grantedAt > now`) 동의 기록은 그 시각까지 invalid로 남고 재동의·철회가 모두 막힌다. 운영자 정정 경로를 만든다 — jobs CLI 명령(`consent:correct`, 마이그레이터급 또는 전용 역할, audit 행 필수)과 runbook. **오픈 전 필수**로 판단(잘못 입력된 미래 시각 기록이 운영에서 고객 동의를 영구 차단할 수 있고 사후 수단이 DB 직접 수정뿐이라 감사 체인과 충돌). 추천: P4 R44(jobs CLI)에 명령을 추가하고 runbook은 P6 R60과 묶는다 | coder(sonnet, 감사·권한은 opus 검토) | 선행 대기(R44) | `back/jobs/src/tasks/consent-correct.ts`, `infra/runbooks/consent-correction.md` | R44 |
| R67 | (선택) 시계 오차 전제(NTP) 운영 체크리스트 반영(R03a 지적 2번): 호스트 NTP 동기화(chrony 등) 확인을 R60 호스트 runbook과 오픈 체크리스트에 한 줄 추가. `REFACTOR_PLAN.md` §7 반영은 Master 영역이라 **Master에게 제안만** 한다 | devops(haiku) | 선행 대기(R60) | `infra/runbooks/**`(R60 문서 내) | R60 |
| R55 | 홈 서버 호스트 준비: PG17 호스트 설치·역할·확장, VPN, TLS, 방화벽, 로컬 비밀, 백업 | devops(sonnet) | **결정 대기(N51)** | `infra/runbooks/staging-host.md`, `infra/staging/**` | N51 |
| R56 | 홈 서버 스테이징 compose 배포·절차·스모크 E2E(R54 재실행) | devops·web-tester(sonnet) | **결정 대기(N51)**, 선행 대기(R52·R55) | `infra/compose/compose.staging.yml`, `infra/runbooks/staging-deploy.md`, `test/web/staging/**` | R52, R55, R54 |
| R57 | (선택) 임시 pm2 공유 환경: api tsx + web 정적 빌드. R56에서 폐기 | devops(sonnet) | **결정 대기(N51)**, 선행 대기(R44·R48·R55) | `infra/staging/pm2/**` | R44, R48, R55 |

**P4 런타임·운영 어댑터(2026-11-21 등록, D-042~D-048 전제. J2에서 P1 직후, 상세 `REFACTOR_PLAN.md` §5 P4)**. 동작을 바꾸지 않는다(기존 테스트 단언 변경 0). 새 파일은 ARCHITECTURE §0·§4.2 위치를 따른다. 어댑터는 `back/api/src/adapters/<종류>/`(현재 평면 파일 `fs-object-store.ts` 등은 R20에서 정리, 이번에 이동하지 않음), 포트는 R20 전까지 `packages/shared/src/ports/`(변경 시 공유 파일 규칙).

| ID | 제목 | 담당(모델) | status | 파일 영역 | 선행 |
|---|---|---|---|---|---|
| R40 | tsup 번들: api `dist/server.js`, jobs `dist/cli.js`, `start`. `MIGRATIONS_DIR`·`BZ_DATA_DIR` 주입(D-046) | coder(sonnet) | **완료**(커밋 dba6418) | `back/{api,jobs,db}/package.json`, `back/{api,jobs}/tsup.config.ts`, `back/db/src/paths.ts`, lockfile | R10 |
| R46 | outbox 생산자 판정(0이면 worker 비활성) | debugger(sonnet) | **완료**(커밋 58bf950) | `refactor/outbox-status.md` | - |
| R41 | `S3ObjectStore` + MinIO 테스트, `BZ_OBJECT_STORE`. 운영 모드에서 fs 거부(D-047) | coder(sonnet) | **완료**(커밋 738a780, 후속 8ff192e, push 완료) | `back/api/src/adapters/object-store/s3.ts`, `back/api/test/adapters/object-store/**`, `back/api/src/{server,config}.ts` 조립 | R40 |
| R42 | `SmtpMailer`·`LogMailer`. 운영 모드에서 LogMailer 거부(D-048) | coder(sonnet) | **완료**(커밋 8ca12a1, 테스트 60초 제한 ee2ea09, push 완료) | `back/api/src/adapters/mailer/{smtp,log}.ts`, `back/api/test/adapters/mailer/**`, `config.ts` | R40 |
| R43★ | 비밀 파일 주입 `BZ_*_FILE` | coder(sonnet), 검토 opus | 선행 대기(R42) | `back/api/src/config.ts`, `back/jobs/src/config.ts`, log-leak 테스트 | R42 |
| R44 | jobs CLI(`migrate`·`bootstrap`·`seed:import --dir`·`audit:verify`·`outbox:dispatch --loop`), 명령별 DB 역할 분리(D-029) | coder(sonnet) | **완료**(커밋 f4953ab, push 완료). 후속 S3·S4 진행 중 | `back/jobs/src/{cli,config}.ts`, `back/jobs/src/tasks/**` | R40 |
| R45★ | 클라이언트 IP 신뢰 경계: `trustProxy` 고정 CIDR, XFF 덮어쓰기, CORS 미허용 테스트(D-043 같은 출처) | coder(opus) → 반박 검토(opus) | 선행 대기(R43). `front/nginx/default.conf`는 R51(P5)과 순차 | `back/api/src/{app,config}.ts`, health, `front/nginx/default.conf` | R43 |
| R48★ | 운영 기준 데이터 부트스트랩: ① `bootstrap` 명령의 `ref.kms_key_version` ② 운영 보험사·양식 데이터 작성 주체 결정(D-045) ③ 빈 DB E2E | coder(sonnet), 데이터 researcher(sonnet), 검토 opus | 선행 대기(R44). **② 작성 주체는 사용자 결정 필요** | `back/jobs/src/tasks/bootstrap.ts`, `data/insurers/**`, `test/e2e/bootstrap/**` | R44 |

done_when(P4)
- **R40**: 번들 실행으로 `/v1/health` 200. 직접 실행 판정(`import.meta.url`↔argv)이 번들에서 동작. pglite 정적 포함 0. `MIGRATIONS_DIR`가 번들 위치와 무관하게 주입된다. 기존 테스트 수 기준선 동일.
- **R46**: 생산자 목록 또는 "없음"과 근거(파일:줄)가 있다.
- **R41**: 업로드 → exists → 다운로드 길이·sha256 일치(MinIO). 운영 모드에서 `BZ_OBJECT_STORE=fs`가 시작 실패한다.
- **R42**: mailpit에서 재설정·초대 메일 수신. 운영 모드에서 LogMailer 선택 시 시작 실패.
- **R43**: 파일과 env 동시 지정 거부. log-leak 테스트에 파일 사례.
- **R44**: 빈 DB에서 migrate → bootstrap → seed:import 2회(멱등) → audit:verify 0 종료. 변조 시 비0. 실 PG(db-postgres 잡).
- **R45**: 비신뢰 출처 위조 XFF가 audit·session·signature·rate-limit 네 곳 모두에서 무시된다. 신뢰 대역 XFF는 반영된다. 외부 Origin preflight 허용 0. 반박 검토 PASS.
- **R48**: 빈 PG → migrate → bootstrap → seed:import 후 TOTP 등록 성공, 청구 대상 보험사 1개 이상 지정 성공. 반박 검토 PASS.
- **P4 게이트**: 빌드 산출물로 실행된다. 빈 DB부터 부트스트랩 E2E 통과. R45 반박 검토 PASS. R66(동의 정정 CLI)은 R44 직후 같은 `back/jobs/src/tasks/` 영역에 추가한다(위 R66 행).

**P4 리뷰 후속 요건(2026-11-21, Master 전달. 해당 TASK가 착수될 때 done_when에 합친다)**

| 코드 | 대상 | 요건 | 근거 |
|---|---|---|---|
| R40-R2 | P5 이미지 TASK(R50 등) | 런타임에 argon2·pg가 external로 필요하다. `migrations/`·`data/`를 이미지에 복사하고 `BZ_MIGRATIONS_DIR`·`BZ_DATA_DIR` env를 준다. `pnpm deploy --prod`는 전체 dependencies를 설치하므로 **D-046 문구를 실제 동작에 맞춘다(정정 완료: D-046 개정 2026-11-21)** | `review/R40_review.md` |
| R40-R3 | 메모 | jobs `dist/cli.js`는 R44로 넘어갔다(R40 범위 밖) | `review/R40_review.md` |
| R41-R2 | P5/P6 IAM 정책 | `s3:ListBucket` 권한을 포함한다. 없으면 S3가 없는 키에 403을 줘서 exists 확인이 500으로 끝난다 | `review/R41_review.md` |
| R41-R3 | R43 | Lightsail은 인스턴스 역할(IAM)이 없을 수 있다. S3 자격 증명 주입 방식을 R43에서 확정한다(`BZ_*_FILE`로 키 주입 등) | `review/R41_review.md` |
| R44-S1(높음) | R43·P5(R52) | 마이그레이터 URL(`BZ_DB_URL_MIGRATOR`)은 일회성 배포 작업 컨테이너에만 준다. api와 상주 jobs(outbox) 컨테이너에는 넣지 않는다. **done_when: compose에서 api·jobs 서비스 env에 MIGRATOR가 없다(검사)** | `review/R44_review.md` |
| R44-S2 | 오픈 후 후속 | `seed:import` 전용 DB 역할(ref 쓰기만)을 추가한다 | `review/R44_review.md` |
| R44-S6 | **정정 완료**(D-044·R60 개정 2026-11-21) | D-044·R60의 "슈퍼유저가 0000 적용" 문구가 README 방식 A(슈퍼유저는 역할·권한만, 마이그레이션은 `bz_migrator`)와 맞지 않는다. `plan/decisions.md`는 planner가 고칠 수 없어 항목만 남긴다 | `review/R44_review.md` |
| R44-Z | R42 lockfile 작업 뒤(작음) | `back/jobs`에 zod를 추가하고 `config.ts`를 zod로 전환한다 | `review/R44_review.md` |

P4 병렬·충돌 영역(J2). **착수 가능 묶음: R40 ∥ R46**(영역 분리, R40이 lockfile 슬롯 점유). R40 뒤: **R44(jobs 영역) ∥ R41→R42→R43(api `adapters/`·`config.ts`)**. R41·R42·R43은 `back/api/src/config.ts`를 모두 고치므로 직렬이고 어댑터 파일만 병렬 작성 후 Master가 조립한다. R45는 R43 뒤 단독, R48은 R44 뒤. R12·R13·R14(P1 잔여)는 루트·CI·shared 파일이라 R40의 lockfile 슬롯과 겹치지 않으면 병행 가능하다.

done_when
- **R01**: `git status --porcelain`이 비어 있다(`env.md` 제외). 로컬 pre-push가 통과하거나, 실패 원인이 로컬 Node 버전 문제임을 근거와 함께 기록한다.
- **R02**: 77개 operationId마다 커버 여부와 tx 표(개수·풀·순서)가 있다.
- **R02b**: 77개 operationId 전부에 성공 1건 + 대표 오류 1건 이상이 커버되고, 현재 코드에서 전부 통과한다.
- **R03a**: 재현 테스트가 수정 전 실패하고 수정 후 통과한다. code-reviewer(opus)가 해소를 판정한다. **병렬**: R02·R03b와 파일 영역이 겹치지 않는다. 협업자 미push 작업과 겹칠 수 있어 충돌 시 rebase로 해소한다.
- **R03b**: 4건마다 해소 여부와 근거(파일:줄)가 있다. R03c: 결함마다 경로와 오픈 조건이 있다.
- **R04**: 통보 완료가 기록돼 있다(완료). 잔여 확인: 미push 목록이 R10 착수 전에 Master 보고에 있다.
- **R05**: D-037~D-041과 N44~N51이 `plan/decisions.md`에 있고, D-015·D-012·N34 메모가 있으며, PLAN §3 표기가 decisions와 일치한다(완료).
- **R10**: ① 검사·CI 초록 ② 경계 테스트에 "각 AREA glob이 실제 파일 1개 이상에 매치" 검사가 있고 통과 ③ 실제 경로 위반 fixture(web에서 `crypto` 전역, back에서 front import, sensitive 밖 `db.crypto`)가 lint 실패 ④ 이동 파일 유사도 95% 이상 ⑤ 테스트 수가 기준선과 같다 ⑥ `pnpm dev` 동작 ⑦ `node tooling/csp-check/check.mjs front/web/dist front/web/security-headers.json`이 통과한다(TASK-097 보존). **단독 실행**(전 영역 공유 파일).
- **R11a**: 템플릿 3벌을 복사하면 lint·typecheck가 통과한다(R11b 테스트에서 확인). R11b와 파일 분리로 병렬 가능.
- **R11b**: ① 모든 영역 glob 실매치 ② A1~A4·A6마다 위반 fixture가 lint 실패 ③ 허용 목록 상한 초과 시 테스트 실패 ④ R11a 템플릿 lint 통과 ⑤ 4개 검사 초록. eslint 설정을 건드리므로 R13·R14와 순차.
- **R12**: `pnpm --filter @bozone/shared test`가 shared 테스트를 실제로 실행하고(실행 수 > 0 출력) 루트 `pnpm test`의 총 테스트 수가 변하지 않는다. `packages/shared/CLAUDE.md`의 안내가 일치한다. 루트·공유 `package.json`을 건드리므로 R11b·R13·R14와 겹치지 않게 직렬.
- **R66**: 미래 시각 동의 기록을 만든 뒤 CLI로 정정하면 동의 판정이 정상화되고 audit 행(누가·무엇을·이전 값)이 남으며 감사 체인 검증(`audit:verify`)이 0 종료다. 권한 없는 역할로는 실행이 거부된다. runbook에 절차·승인자가 있다.
- **R67**: 호스트 runbook과 오픈 체크리스트에 NTP 동기화 확인 명령과 허용 오차가 있다.
- **R13**: `sw.js`에 `/v1` 패턴이 있고 web 테스트가 통과한다. R14와 병렬 가능(파일 분리).
- **R14**: 모든 잡이 초록이고 고의 실패 커밋에서 해당 잡만 실패한다(확인 후 revert). CI 설정은 단독 직렬.
- **R55**: ① 협업자 기기에서 VPN + HTTPS로 접속해 보안 컨텍스트(`crypto.subtle`, `__Host-rt`)가 동작한다 ② 공용 인터넷에서 포트 스캔 시 열린 포트 0이고 PG는 외부 접속 불가다 ③ 비밀이 저장소·이미지에 0건이고 서버 로컬 0400 파일이다 ④ 합성 데이터 정책 문서화 ⑤ 백업 → 복구 1회 기록. 운영 (e) 결정과 독립이다(운영 배포 대상은 바꾸지 않는다).
- **R56**: R54 흐름(가입 → TOTP → 고객 → 청구 → 첨부 → 서명)이 스테이징에서 통과하고 콘솔·CSP 오류 0이다. R45의 위조 XFF 테스트를 **스테이징 토폴로지(Tailscale/Caddy 경유)**에서 재실행해 통과한다. 이미지 sha 배포 → 직전 sha 롤백 → 재배포 1회 기록(R61 스크립트화의 입력).
- **R57**: VPN + HTTPS에서 협업자가 로그인·고객 등록까지 한다. R56 착수 시 `pm2 delete`와 설정 삭제로 폐기하고 runbook에 반영한다(폐기 확인이 R56 done_when 일부).

병렬·충돌 영역: P0에서 R02 ∥ R03b ∥ R03a는 파일 영역이 분리된다(R02b는 R02 뒤). P1은 **R10 단독 → (R11a ∥ R11b) → R13 ∥ R14**이며 eslint 설정(R11b)과 CI(R14)는 서로 직렬이다. R55는 R10~R14와 파일이 겹치지 않아 N51 결정 직후 병행 가능하다.

**TASK-097(완료, 커밋 427f04b)와의 관계**: 보안 헤더의 단일 원천은 `apps/web/security-headers.json`(R10 이후 `front/web/security-headers.json`)이고 `tooling/csp-check`가 CI에서 검사한다. nginx 헤더(R51)는 이 파일에서 생성하거나 검사로 일치를 강제하며, 수기로 따로 쓰지 않는다. M0 표의 TASK-097 행 status는 완료로 갱신했다.

### UX — 프론트 재정비(shadcn·사이드바 셸·신규 기능·U-1~U-4 서버) (2026-11-26, 근거 `plan/log/2026-11-26_owner-review-1.md`, `design/DESIGN_SPEC_v2_shadcn.md`, `info/2026-11-26_ui-stack-research.md`)

번호는 `UX-NN`을 쓴다(TASK-NNN·R번호와 겹치지 않음). 전제(Master 결정): shadcn은 Radix 유지, sonner·Radix ScrollArea 미사용·자체 Toast 유지, 사이드바 셸(데스크톱 36px 조밀, coarse 44px), 주소 검색은 api가 juso 프록시(승인키 수령 후 착수), 서비스명(inzent)은 범위 밖(`BRAND_NAME` 상수만 UX-28에서 준비). 반성(R1 리뷰): **UI TASK는 스테이징 실점검이 done_when에 들어가야 완료다.** 모델 등급 H=haiku·S=sonnet·O=opus, 토큰은 TASK당 읽기 포함 대략치(K=천).

**트랙**: F 기반(직렬, 게이트) · C 공통 부품 · S 화면 · N 신규 기능 · B1 서버 D-057→D-058 · B2 서버 D-059·juso·첨부 한도. **F 완료 전에는 C·S·B의 front 작업을 시작하지 않는다.** 예외로 N의 엔진(UX-30·32)·B1/B2 서버 쪽(UX-40·42·44, D-057~059 검토 통과 후)은 F와 병렬로 시작해도 된다(`packages/shared`·`back/`만 건드림).

| ID | 제목 | 담당(모델·토큰) | status | 파일 영역 | 선행 |
|---|---|---|---|---|---|
| UX-01a | **기반 공사 ①** shadcn 초기화(`shadcn@4.23.1`, TW v4, Radix 유지), 이후 TASK가 쓸 의존성(radix·day-picker·cmdk·input-otp·lucide·rhf/zod 여부 9-7은 Master 결정 후)을 **전부 한 번에** 설치, 토큰(`global.css` OKLCH, 1-6 밀도 토큰), Pretendard 자체 호스팅(`pretendard` 1.3.9 가변 서브셋), `shadcn/sonner.tsx`·ScrollArea 제거, sidebar·sheet·tabs·dropdown-menu·breadcrumb·alert·skeleton·pagination·progress 추가, 모달 스크롤잠금 CSS 사전 포함, 사이드바 접힘 상태 localStorage 전환 | coder(S, 300K) | 착수 가능 | `front/ui/{package.json,components.json,src/shadcn/**}`, `front/web/{package.json,src/app/global.css,vite.config.ts}`, `front/design-tokens/**`, lockfile(슬롯) | 없음 |
| UX-01b | **기반 공사 ②** 대비 검사: `contrast-pairs.mjs`를 1-5 쌍으로 갱신해 `check-contrast` 실행, 실패 쌍 조정, `check-font-input.mjs`를 "coarse 포인터에서만 16px"로 완화(Master 승인 9-3) | coder(S, 120K) | 선행 대기 | `front/design-tokens/{scripts,test}/**` | UX-01a |
| UX-01c | **기반 공사 ③** CSP 실측: 프로덕션 빌드를 스테이징 CSP 헤더로 서빙해 shadcn 컴포넌트 샘플 페이지(Dialog·Popover·Calendar·Command·Sheet·Sidebar·Tabs·InputOTP·Toast·모달 스크롤잠금)의 콘솔 위반을 수집, `media-src`·`img-src blob:` 필요 여부 확인, csp-check에 "런타임 style 태그 0개" 단언 제안 | web-tester(S, 150K), 필요 시 devops(H) | 선행 대기 | `test/web/csp/**`, `front/web/security-headers.json`(수정은 devops 별도 TASK) | UX-01a |
| UX-10 | AppShell(SidebarProvider·AppSidebar·Topbar, `navItems`+`visible(role)`, 링크 렌더러 주입)·PageHeader | coder(S, 250K) | 선행 대기 | `front/ui/src/{app-shell,page-header}/**` | UX-01 |
| UX-11 | DatePicker(Popover+Calendar+직접 입력 마스크, 트리거 아래 배치, 연·월 드롭다운, 한국어) — R1-11 | coder(S, 150K) | 선행 대기 | `front/ui/src/date-picker/**`, `front/ui/test/date-picker.test.tsx` | UX-01 |
| UX-12 | RrnInput(13자리 마스킹·보기 토글·자동 재가림, 체크섬·세기 판정은 `@bozone/shared` 함수 사용, ui에 로직 없음) | coder(S, 120K) | 선행 대기 | `front/ui/src/rrn-input/**`, 필요 시 `packages/shared`의 rrn 함수(공유 파일 규칙) | UX-01 |
| UX-13 | FileDropzone(드래그·붙여넣기·다중·진행률·썸네일·순서 변경·한도 거부) — R1-22 | coder(S, 200K) | 선행 대기 | `front/ui/src/file-dropzone/**` | UX-01, UX-01c(blob: 확인) |
| UX-14 | CustomerCombobox(서버 검색·디바운스·동의 StatusBadge·빠른 등록 Sheet 슬롯) | coder(S, 150K) | 선행 대기 | `front/ui/src/customer-combobox/**` | UX-01, UX-16 |
| UX-15 | QR 컴포넌트(`qrcode` toCanvas/dataURL)·6자리 OTP 입력(input-otp 또는 6칸 자체 구현, 01c 결과 따름) | coder(S, 120K) | 선행 대기 | `front/ui/src/{qr-code,otp-input}/**` | UX-01c |
| UX-16 | StatusBadge·ToggleBadgeGroup·Notice(Alert 래퍼)·EmptyState·DescriptionList·StepDialog | coder(S, 150K) | 선행 대기 | `front/ui/src/{status-badge,toggle-badge-group,notice,empty-state,description-list,step-dialog}/**` | UX-01 |
| UX-20 | 앱 셸 적용: `app/routes.tsx`·레이아웃 교체, 기존 AppHeader 제거, 홈 최소 대시보드(최근 고객·제출 대기 청구), 메뉴 9개 자리(미구현 항목은 항목 숨김) | coder(S, 250K) | 선행 대기 | `front/web/src/{app/**,pages/home*,pages/layout*}`(라우트·진입점 소유는 이 TASK만) | UX-10 |
| UX-21 | 고객 목록: 툴바(검색·퍼널 아이콘 필터·정렬 Popover·칩), 테이블 40px, StatusBadge — R1-17 | coder(S, 200K) | 선행 대기 | `front/web/src/features/customers/{list,components}/**`, `pages/customers.*` | UX-20, UX-16 |
| UX-22 | 고객 등록 폼: 2열 조밀 폼, RrnInput(생년월일·성별 읽기 전용 파생), 등록 후 동의 안내 자리 — R1-07·12·13. 주민번호 저장·중복 연결은 ~~UX-41~~ SE-12. (2026-11-27) 화면 배치만 하고 저장 경로는 지금 flows를 그대로 쓴다(평문 전환은 SE-17이 뒤에서 직렬로) | coder(S, 250K) | 선행 대기 | `front/web/src/features/customers/{create,components}/**` | UX-20, UX-12, UX-11 |
| UX-23 | 고객 상세: 탭 5종(URL 동기), 동의 탭 자리, ~~메모 문구 "등록한 기기에서 열람"(R1-15)~~ → **문구 "2단계 인증 확인 후 열람"**(D-060, R1-15 정정), 보장분석 탭 자리. 열람 흐름 변경은 SE-17 | coder(S, 250K) | 선행 대기 | `front/web/src/features/customers/detail/**` | UX-20, UX-16 |
| UX-24 | 청구 작성 개편: 섹션형+sticky 요약, 보험 종류 ToggleBadgeGroup, CustomerCombobox, 사고 섹션 통합(저장 모델 둘인지 먼저 확인·보고 — R1-20), FileDropzone. 동의 게이트 UI는 자리만(UX-43). (2026-11-27) 새 암호화 코드를 추가하지 않고 기존 flows 호출만 옮긴다 — 평문 전환은 SE-17(직렬, Q-SE1) | coder(S, 400K) | 선행 대기 | `front/web/src/features/claims/**` | UX-20, UX-13, UX-14, UX-16, UX-11 |
| UX-25 | ~~보안 화면: 기기 키 한 줄 행·2단계 인증 QR·직접 입력 접기·위험 링크 분리 — R1-01·02~~ | — | **대체됨(SE-16)** | — | — |
| UX-26 | 보장분석 화면 개편: 입력 Collapsible 자동 접힘, "분석 결과" 용어, 사용법 모달(영상은 사용자 제공, 없으면 placeholder), 저장 영역 자리 — R1-04·05·06 | coder(S, 250K) | 선행 대기 | `front/web/src/features/coverage-analysis/**` | UX-20, UX-14 |
| UX-27 | 고객 일괄 업로드: 템플릿 내려받기, CSV·XLSX 파싱(`papaparse`·`read-excel-file`), 미리보기·검증, 중복 표시(서버가 행별 `customer_rrn_set` 결과로 보고, D-057 서버판 ③ — 브라우저 bidx 계산 없음), 오류 CSV — R1-08 | coder(S, 300K) | 선행 대기 | `front/web/src/features/customers/bulk-import/**` | UX-21, UX-13, UX-16, SE-11(중복 부분) |
| UX-28 | 용어집 일괄 정정(7장)·`BRAND_NAME` 상수 한 곳(교체는 범위 밖)·남은 CSS Modules 구 컴포넌트 제거 | coder(H, 100K) | 선행 대기 | 화면 전체 문구·구 컴포넌트(직렬 단독) | UX-21~26 |
| UX-29 | 조직 관리 흐름 점검(R1-23): 초대→mailpit 메일→수락→역할→보조자 배정을 스테이징에서 끝까지. 결함은 `info`가 아닌 `test/web/`에 기록 후 Master | web-tester(S, 150K) | 선행 대기 | `test/web/org/**` | UX-20 |
| UX-30 | 실손 계산 엔진(2~5세대): `info/reference/dashboard-reference.html`의 계산 로직을 순수 함수로 이식, 골든 테스트(참조 값 대조) | coder(S, 250K), 검토 code-reviewer(S) | 착수 가능 | `packages/shared/src/incubating/indemnity/**`, `packages/shared/test/**` | 없음 |
| UX-31 | 실손 계산기 화면 + "청구에 반영" 연결(청구 작성 연결은 UX-24 뒤) | coder(S, 200K) | 선행 대기 | `front/web/src/features/indemnity-calc/**` | UX-20, UX-30, UX-16, UX-24 |
| UX-32 | 고지의무 판정 엔진: 참조 HTML 로직 이식, 결과 3분류, 골든 테스트 | coder(S, 250K), 검토 code-reviewer(S) | 착수 가능 | `packages/shared/src/incubating/disclosure/**` | 없음(UX-30과 shared export 직렬: Master 연결) |
| UX-33 | 고지의무 판정 화면(DatePicker 범위, 면책 Notice 고정) | coder(S, 200K) | 선행 대기 | `front/web/src/features/disclosure/**` | UX-20, UX-32, UX-11, UX-16 |
| UX-34 | 보험사 목록 화면(47곳, 검색·분류, 팩스 복사, 포털 링크). 서버에 목록 읽기 엔드포인트가 있는지 먼저 확인, 없으면 Master에 보고 | coder(S, 200K) | 선행 대기 | `front/web/src/features/insurers/**`(API 필요 시 `back/api/src/modules/insurers/**`는 Master 승인 후) | UX-20, UX-16 |
| UX-35 | 감사 로그 검증 화면(관리자): 먼저 designer가 화면 스펙 작성(스펙 9-10), 이후 구현 | designer(S, 100K) → coder(S, 250K) | 선행 대기 | `design/**` → `front/web/src/features/audit-verify/**` | UX-20 |
| UX-40★ | ~~D-057 서버(기기 키·조직 색인 키판)~~ | — | **대체됨(SE-11)** | — | — |
| UX-41★ | ~~D-057 front(keystore 암호화·bidx 계산)~~ | — | **대체됨(SE-12)** | — | — |
| UX-42★ | D-058 서버판: `consent_request`(+`channel`·대면 메타, schema §11-4)·DEFINER 함수·`consent_evidence`(api가 테넌트 DEK로 암호화), 청구 제출 동의 게이트 + PDF 평문 데이터 API 게이트·`document_ready` 판정, assistant 동의 수집(8A), 철회 경고(R-13), DB·shared 엇갈림 픽스처, shared `validateConsentRecord`·`checkClaimConsents` 개정, `in_person`이면 2차 확인·시도 제한 열 NULL 허용 CHECK, 마이그레이션 0033 | coder(O, 500K) → 반박 검토(O, 150K) | 선행 대기 | `back/db/migrations/**`(0032), `back/api/src/modules/{consents,claims}/**`, `packages/shared/src/consents/**`(공유 규칙) | SE-02, SE-07(번호 0031), SE-06(sensitive 경로) |
| UX-43 | D-058 front: 동의 탭(대면 서명·링크 보내기), 고객용 동의 링크 페이지(**평문 제출, 브라우저 암호화 없음**), 청구 제출 게이트 UI | coder(S, 400K) | 선행 대기 | `front/web/src/features/{consents,claims/gate}/**`, `pages/consent-link*` | UX-42, UX-23, UX-24, SE-15 |
| UX-44 | D-059 서버판: `app.coverage_analysis`(api 암호화, `assert_dek_tenant`), field type 8, 256KiB 상한, `collect_use` 없으면 저장 거부, zod + 13자리 패턴 거부, RLS·트리거, 마이그레이션 0035 | coder(S, 250K), 스키마 검토(O, 80K) | 선행 대기 | `back/db/migrations/**`(0035), `back/api/src/modules/coverage-analysis/**` | SE-02, SE-11(번호), SE-06 |
| UX-45 | D-059 front: 결과 저장(평문 API)·목록·열기(담당자만)·삭제, assistant는 저장만, 고객 상세 보장분석 탭 연결 | coder(S, 200K) | 선행 대기 | `front/web/src/features/coverage-analysis/{save,list}/**`, `features/customers/detail/coverage-tab*` | UX-44, UX-26, UX-23, SE-15 |
| UX-46 | 주소 검색 api: juso 프록시(디바운스·캐시·쿼리 미로깅, 키는 `BZ_*_FILE`), 호출 한도 확인 | coder(S, 200K) | **결정 대기**(승인키 수령 후 착수) | `back/api/src/modules/address/**`, `back/api/src/config.ts`(공유) | 승인키 |
| UX-47 | AddressSearch UI(Dialog·Tabs·결과 리스트)와 고객 등록 연결, 키 전에는 수동 입력 fallback만 | coder(S, 150K) | 선행 대기 | `front/ui/src/address-search/**`, `features/customers/create/address*` | UX-46, UX-22 |
| UX-48 | 첨부 한도 조사(보험사·팩스 한도, R1-21)와 한도 설정값화(기본 50건·장당 20MB 유지) | researcher(S, 100K) → coder(S, 100K) | 착수 가능(조사) | `info/**` → `back/api` config·`features/claims/attachments*` | 조사 후 UX-13 |
| UX-90 | 통합 스테이징 점검: 가입→TOTP 등록(필수)→**새 기기 승인**→고객 등록(중복)→동의→청구(게이트)→보장분석 저장→계산기·고지의무·보험사 목록, 콘솔·CSP 오류 0. 보안 흐름 세부는 SE-23이 맡고 여기서는 업무 흐름만 | web-tester(S, 250K) | 선행 대기 | `test/web/staging/**` | UX-20~35, SE-12, UX-43·45, SE-23 |

done_when(UX)
- **공통(모든 UI TASK)**: ① `pnpm lint·format:check·typecheck·test` 초록 ② 프로덕션 빌드의 콘솔 CSP 위반 0 ③ 스테이징(bozone.subpa.kr) 실점검 통과(web-tester 또는 사용자). 아래는 TASK별 추가분.
- **UX-01a**: `shadcn add`가 `front/ui/src/shadcn/`에 정상 생성, `sonner`·ScrollArea import 0건, Pretendard 파일이 번들에 포함되고 외부 폰트 요청 0, 이후 TASK에 필요한 의존성이 lockfile에 모두 있다. 스테이징 실점검 통과(샘플 페이지 렌더·폰트 적용 확인).
- **UX-01b**: 1-5 대비 쌍 전부 통과(실패 쌍 조정 근거 기록), 16px 규칙 테스트가 coarse 조건으로 바뀌어 통과. 스테이징 실점검 통과.
- **UX-01c**: 컴포넌트별 위반 수집표(위반 0 또는 원인·대응안)가 있고, 필요한 CSP 변경 목록이 devops TASK로 분리된다. 스테이징 실점검 통과(web-tester, 프로덕션 빌드).
- **UX-10~16**: 컴포넌트마다 단위 테스트(상호작용·접근성: 키보드, aria), 업무 로직·API 호출 0(경계 lint 통과), 폭 360·1280에서 깨짐 없음, 스테이징 실점검 통과. UX-11: 팝오버가 트리거 아래 떠 마우스에서 멀지 않고 공간 부족 시 위로 뒤집히며 직접 입력 마스크가 동작한다. UX-13: 50장 선택 시 스크롤 유지, 한도 초과 즉시 거부.
- **UX-20~28**: 화면별로 리뷰 항목(R1-xx 대조표 8장)이 화면에서 동작하고 구 CSS Modules 컴포넌트 import가 해당 화면에서 0이다. UX-24는 "사고 정보 저장 모델 확인" 결과가 보고서에 있다. UX-28은 용어집 금지어 grep 0건. 모두 스테이징 실점검 통과.
- **UX-29**: 초대→수락→역할→보조자 배정이 스테이징에서 끝까지 통과하고 결함 목록이 있다.
- **UX-30·32**: 참조 HTML 값과 골든 테스트 일치(케이스 수 명시), `Date.now()`·I/O 0, ARCHITECTURE §4.2 경계 lint 통과. **UX-31·33·34·35**: 화면에서 계산·판정·목록이 참조와 같은 결과를 내고 스테이징 실점검 통과.
- **UX-42~47(서버·보안)**: (2026-11-27) D-057~059 서버판과 D-060이 SE-02 반박 검토를 통과한 뒤 착수. 실 PG(db-postgres 잡) 통과, RLS·감사 체인 `audit:verify` 0 종료, OpenAPI 스냅샷 변경은 의도한 것만. front 쪽(UX-41·43·45·47)은 스테이징 실점검 통과. UX-46은 키 파일 주입(저장소에 0건)·쿼리 로그 미기록 검사.
- **UX-90**: 위 흐름 전부 통과, 콘솔·CSP 오류 0, 결과 `test/web/staging/` 기록.

병렬·충돌 영역
- **직렬 게이트**: UX-01a → (UX-01b ∥ UX-01c) → C·S·B front 시작. lockfile은 UX-01a만 건드린다(이후 TASK가 의존성이 더 필요하면 Master에 보고).
- **UX-01 이전부터 병렬 가능**: UX-30, UX-32(`packages/shared`, shared `index.ts` 연결은 Master 직렬), UX-48 조사, ~~UX-40·42·44 서버~~ (2026-11-27) UX-42·44 서버는 SE v2 순서를 따른다(마이그레이션 0029 SE-00 → 0030 SE-04 → 0031 SE-07a → 0032 SE-07b → 0033 UX-42 → 0034 SE-11 → 0035 UX-44 → 0036 SE-20).
- **C 트랙**: UX-10~16은 `front/ui/src/<컴포넌트>/` 폴더가 서로 달라 동시 3개까지 병렬. `front/ui/src/index.ts` export 줄은 각 TASK가 보고서에 적고 Master 지정 한 워커가 마지막에 한 번에 연결한다. UX-14는 UX-16(StatusBadge)과 직렬.
- **S 트랙**: UX-20이 `app/routes.tsx`·layout을 소유한다(먼저). 이후 화면 TASK는 자기 `features/<기능>/`·`pages/<자기 페이지>`만 고치고, 라우트 추가가 필요하면 Master에 보고. 같은 `features/customers/`의 `list`(21)·`create`(22)·`detail`(23)은 하위 폴더가 분리돼 병렬 가능하나 UX-41은 22·23 뒤 직렬. UX-28은 전 화면 문구를 건드려 단독.
- **권장 동시 실행**: 3개 이하(AGENTS §10).

토큰 합계(대략, 검토·재작업 별도): F 570K · C 1,140K · S 2,350K · N 1,400K · B 2,950K(검토 포함) · 통합 250K = **약 8.7M**, 재작업·검토 여유 포함 **9~10M**.
(2026-11-27 정정) UX-25(150K)·UX-40(650K)·UX-41(400K)이 SE로 넘어가고 UX-27·42~45가 줄어 UX 트랙은 **약 7.2M**이 된다 [추정]. SE 트랙은 아래 별도.

### SE v2 — 서버 측 암호화 전환·인증 재설계 (2026-11-27, SE-02 반박 `review/SE-02_D-060-061_rebuttal.md` 반영) — **기준**

바뀐 점(초판 대비): ① 폐지 기능을 먼저 지우는 **SE-00** 신설 ② SE-05를 SE-07에 합침 ③ 이메일 기기 승인은 **SE-08b(단계 2)** 로 분리 ④ SE-14(외부 앵커)는 **후속(오픈 후)** [제안, Master 확인] ⑤ B1·B2·S3·S4·S5·S6 done_when 추가 ⑥ 마이그레이션 번호 재배정 ⑦ `assert_dek_tenant`의 옛(기기 래핑) 분기를 두지 않는다 — 운영 데이터 0·SE-21 스테이징 초기화·Q-SE3 허용을 근거로, 전환기 호환 비용을 없앤다.

단계: **[1] MVP = 스테이징 전환 완료**(서버 암호화·쿠키 인증·TOTP 필수·기존 기기 승인으로 스테이징이 끝까지 동작) / **[2] 오픈 전 = 운영 오픈 게이트**(D-057 서버판·이메일 승인·법률·운영 KMS·K12·정리) / **[후속]** 오픈 후.

운영 메모(2026-11-27): GitHub Actions가 결제 문제로 멈춰 있다. 배포는 수동 `deploy.sh`로 한다(CI 초록 확인은 로컬 pnpm verify로 대체). 협업자 인계: `packages/shared` rbac `key.loss_declare` 권한·테스트 정리(SE-00에서 협업자 영역이라 남김).

원칙(초판 유지): main 일자 운영, 커밋마다 CI 초록, 각 TASK가 자기가 깨뜨린 테스트를 같은 TASK에서 고친다, AGENTS §8 게이트, 공통 done_when ①~⑥(초판 원칙 절과 같음: lint·test·실 PG·`audit:verify`·OpenAPI 의도 변경·**스테이징 실점검**·평문 로그 grep).

| ID | 단계 | 제목 | 담당(모델·토큰, 게이트 포함) | status | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| SE-01 | 1 | 결정 기록(초판) + SE-02 반영 개정 | architect(O, 150K + 80K) | **완료(재판정 대기)** | `plan/{decisions,schema,tasks}.md` | 사용자 결정 |
| SE-02 | 1 | 반박 검토(1차 완료: D-060 조건부 PASS, D-061 FAIL) → **재판정** | reviewer(O, 150K + 80K) | 재판정 대기 | `review/**` | SE-01 개정 |
| SE-00 | 1 | **(완료, 0029)** **폐지 기능 선삭제**: 키 분실(`modules/key-loss/**`·`features/key-loss/**`·0017 `key_loss_*`), D-055 건너뛰기·D053-M3a 증인(0025·0026, `enrollment.ts` 5-2~5-4, Witness 화면), 파기 잡(`jobs/tasks/key-shred.ts`, 0018 `key_shred_*`·`internal_key_shred*` 정책·`file_unpurged_dek`), `sensitive_reentry`(+재입력 표시 화면), 0028 `dek_unrecoverable`, compose `key-shred` 서비스, 관련 테스트·docs/api 절. 마이그레이션 0029(제거 1차, schema §11-3 "1차" 행) | coder(S, 250K) → debugger(S, 60K) → 반박(O, 60K) | **완료** | 위 경로 + `back/db/migrations/0029_*.sql`, `back/db/test/**`, `infra/compose/compose.yml`(이 TASK만) | SE-02 재판정 PASS |
| SE-03 | 1 | KEK 공급자(AWS KMS 어댑터·로컬 파일)·테넌트 DEK/색인 키 서비스·캐시·EncryptionContext·AAD 기반 DEK 선택·운영 로컬 KEK 기동 거부 | coder(O, 320K) → debugger(S, 70K) → 반박(O, 110K) | **완료**(KEK 공급자 구현, 데이터 경로 연결은 SE-06) | 초판 SE-03과 같음(`config.ts` 공유는 이 TASK만) | SE-02 (∥ SE-00) |
| SE-04 | 1 | 마이그레이션 0030(키 구조): `data_key` 테넌트 키화, `assert_dek_tenant`(옛 분기 없음), field type 9·252, `file_object.file_key_enc`, `sigreq_submit` 서버 경로 | coder(O, 330K) → debugger(S, 70K) → 반박(O, 100K) | **완료**(0030, `assert_dek_owner` 전환기 분기는 SE-06 뒤 제거) | `back/db/migrations/0030_*.sql`, `back/db/test/**` | SE-00(번호), SE-02 |
| SE-05 | — | 마이그레이션 0031(인증·세션·기기 승인) = SE-07a | coder(O)→반박(O) | **SE-07a(0031)로 완료**(`code/TASK-SE-05.md`, `review/SE-05_review.md`). API 연결·옛 함수 회수는 SE-07 | `back/db/migrations/0031_*.sql` | — |
| SE-06 | 1 | `modules/sensitive` 단일 경로 + 고객·계좌·청구·당사자 평문 입출력, 마스킹, `sensitive_full_view` 감사, K7 게이트(**세션 state=active·기기 증명 완료일 때만**, B1), 로그 위생, `decryptField` import 한정 lint + `wrapDek`·`unwrapDek`·`rewrapDek` 새 import 금지 lint. **done_when 추가**: ① `assert_dek_owner`의 기기 래핑 통과 분기 제거(`assert_dek_tenant` 위임만, 0030 전환기 분기) — 새 마이그레이션 필요 시 번호는 Master 확정 ② `BZ_KEK_PROVIDER` prod-like 필수·production은 `aws-kms`만 허용, `image-smoke.sh` ⑥·`tooling/compose/compose.test.mjs` `SECRET_ENV` 갱신(SE-03 M3) | coder(O, 460K) → debugger(S, 110K) → reviewer(O, 110K) | 선행 대기 | 초판 SE-06과 같음 | SE-03, SE-04, SE-21(스테이징 초기화 먼저) |
| SE-07 | 1 | 인증(D-061) **마이그레이션 0031 + API**: 쿠키 2개(14분/1일)·**절대 상한 7일**, Bearer 폐지, `/auth/session`(현재 sealed challenge 재조회 포함, S3), 로그인 TOTP 필수·등록 모드, 복구 코드 재등록, **관리자 초기화 B2 규칙**(전 세션 폐기·재등록은 기존 기기 또는 관리자 발급 일회성 코드만·감사·본인 알림), 전 비안전 메서드 Origin 훅(+`Sec-Fetch-Site` 보조, 예외 목록), K5 세션, **기기 바인딩 소지 증명(B1)**: `auth_session_admit`·바인딩·승인 직후 전환 모두 HPKE challenge 필수, `/devices/:id/use` 교체, refresh 증명(누락 401·불일치만 폐기, 직전 토큰 10초 유예 유지, S3). **0031(SE-07a)은 DB 부분 완료**, 남은 것은 API와 마이그레이션 0032(SE-07b). **done_when 추가(같은 릴리스)**: ① 옛 2인자 `auth_refresh_rotate`·`auth_session_bind_device`·`auth_session_create` 회수(bz_app EXECUTE REVOKE 또는 DROP, 0032), 회수 뒤 bz_app 호출 시 42501/42883 테스트 ② `CHECK (state <> 'active' OR device_key_id IS NOT NULL)` 추가·남은 policy 1 세션 폐기 ③ `totp_begin`에 기존 기기 증명 경로(관리자 초기화 대상 재등록 ①) 추가 ④ `auth_session_active`·`auth_session_mfa`의 pending 처리, 티켓 코드 페퍼 HMAC·엔트로피 ⑤ `AuditAction`에 0031 감사 코드 추가 ⑥ pending 기기 정리(m3)·pending 15분 만료 UX | coder(O, 560K) → debugger(S, 130K) → 반박(O, 160K) | 부분 완료(0031 DB) | `back/db/migrations/0031_*.sql`(완료)·`0032_*.sql`, `back/db/test/auth*`, `back/api/src/auth/**`, `back/api/src/modules/auth/**`, `back/api/src/modules/devices/routes.ts`의 `/use` 라우트(SE-08과 직렬), access 검증 플러그인 | SE-04 |
| SE-08a | 1 | 기기 API(기존 기기 승인만): 요청·기존 기기 승인(소지 증명 + TOTP 5분)·폐기·목록, 상한 3, 승인 대기 세션 = 승인 API 외 전부 403, 관리자 초기화 뒤 첫 기기 승인 경로(관리자 일회성 코드) | coder(O, 260K) → debugger(S, 50K) → 반박(O, 70K) | 선행 대기 | `back/api/src/modules/devices/**` | SE-07 |
| SE-09 | 1 | 파일 서버 발급 키 | coder(O, 260K) → debugger(S, 50K) → reviewer(O, 70K) | 선행 대기 | `back/api/src/modules/files/**` | SE-03, SE-04 |
| SE-10 | 1 | 서명 링크 서버판(M6 비노출) | coder(S, 230K) → reviewer(O, 70K) | 선행 대기 | `back/api/src/modules/signing*/**` | SE-06 |
| SE-15 | 1 | front 기반 전환: keystore 축소(ECDH 기기 키·HPKE challenge·파일 키), 쿠키 세션·`/auth/session`, RTK baseQuery, **refresh 단일 비행**(`navigator.locks` + BroadcastChannel로 결과·sealed challenge 공유, S3), `generated.ts` 재생성 | coder(O, 380K) → reviewer(O, 100K) | 선행 대기 | `front/web/src/platform/**`, `front/web/src/state/sessionSlice.ts` | SE-07, SE-08a, SE-09 |
| SE-16 | 1 | front 보안 화면(UX-25 흡수): 로그인 TOTP·QR 등록·복구 코드·복구 재등록, 관리자 코드 입력 재등록, 승인 대기 화면, 기기 목록·폐기·승인, 조직 관리 OTP 초기화(일회성 코드 발급·대면 확인 안내), 세션 2개·기기 3대 안내 문구 | coder(S, 360K) → web-tester(S, 70K) | 선행 대기 | 초판 SE-16과 같음(`features/key-loss`는 SE-00이 삭제) | SE-15, UX-15 |
| SE-17 | 1 | front 업무 경로 평문 전환 + M7 front 문구 | coder(S, 400K) → web-tester(S, 80K) | 선행 대기 | 초판 SE-17과 같음 | SE-15, SE-06, SE-09, SE-10 |
| SE-19 | 1 | 테스트 헬퍼 서버판(쿠키·TOTP·기기 증명 로그인)·남은 테스트 이전·characterize 재기준(Q-SE2) | debugger(S, 200K) | 선행 대기 | `back/api/test/**`, `test/**` | SE-07(헬퍼) |
| SE-21 | 1 | 스테이징 전환(초기화·로컬 마스터키·런북 "실데이터 금지") | devops(S, 120K) | 선행 대기 | `infra/**`(compose는 SE-00 뒤), `docs/infra/**` | SE-03, SE-00 |
| SE-23 | 1 | 스테이징 보안 흐름 실점검(단계 1 범위) | web-tester(S, 220K) | 선행 대기 | `test/web/se/**` | SE-16, SE-17, SE-19 |
| SE-08b | 2 | 이메일 기기 승인(K6 대체 경로): 링크 15분·대상 기기 고정·TOTP 필수·재설정 24시간·조직 owner·admin 금지·**TOTP 초기화(관리자·복구 재등록) 뒤 첫 새 기기 불가**(B2) + 이메일 승인 페이지 | coder(O, 140K) → 반박(O, 60K) (front 포함) | 선행 대기 | `back/api/src/modules/devices/email*`, `front/web/src/pages/device-approve*`(라우트는 Master) | SE-08a, SE-16 |
| SE-11 | 2 | D-057 서버판: 마이그레이션 0034, `customer_rrn_set`(**(tenant, owner) advisory lock 아래 살아 있는 전 버전 확인 후 삽입**, S4)·`customer_rrn_dedup`·DB 쿼터·집계 감사, 동의 강제·철회 즉시 삭제, 색인 키 회전 잡, 일괄 경로 | coder(O, 380K) → debugger(S, 70K) → 반박(O, 110K) | 선행 대기 | 초판 SE-11과 같음(번호 0034) | UX-42(0033), SE-06 |
| SE-12 | 2 | D-057 front | coder(S, 240K) → web-tester(S, 40K) | 선행 대기 | 초판 SE-12와 같음 | SE-11, SE-17, UX-22, UX-23 |
| SE-13 | 2 | jobs: KEK 재래핑, 테넌트 해지 파기, 동의 만료 13자리 삭제(`key-shred` 제거는 SE-00) | coder(S, 150K) → debugger(S, 30K) | 선행 대기 | `back/jobs/src/tasks/**` | SE-04, SE-03 |
| SE-18 | 2 | 대외 문서·법률 문구(M7·M8) | doc(S, 200K) → 사용자 법률 확인 | 선행 대기 | 초판 SE-18과 같음 | SE-07·08a API 확정 |
| SE-20 | 2 | 제거 2차(contract): 마이그레이션 0036(§11-3 "2차" 행), crypto-core DEK 래핑 함수·shared crypto-ports 정리, 옛 enrollment 재래핑 코드. **done_when 추가**: SE-06이 `assert_dek_owner`의 기기 래핑 통과 분기를 제거하지 않았다면 여기서 제거 확인(`assert_dek_tenant` 위임만 남김, `m9-tenant-keys` "전환기" 케이스 기대값 P0001) | coder(O, 150K) → debugger(S, 40K) → 반박(O, 60K) | 선행 대기 | `back/db/migrations/0036_*.sql`, `packages/crypto-core/**`, `packages/shared/src/crypto-ports/**`(공유) | SE-08a, SE-15~17, UX-44(0035) |
| SE-22 | 2 | 운영 준비 + **운영 오픈 게이트**(KMS·키 정책·알람·IAM 키·K12 수단(N-SE1 결정 후)·KMS 키 정책 관리 주체 = 승인자 [제안 E]) | devops(S, 200K) → 반박(O, 100K) | 결정 대기(N-SE1·N-SE2·사용자 할 일) | 초판 SE-22와 같음 | SE-03, 사용자 할 일 |
| SE-14a | 2 | `support_access_grant` 연동(grant 없는 지원 세션의 sensitive 호출 거부·감사) + 최소판 외부 앵커(체인 머리 해시를 하루 1회 외부 메일로 발송하는 잡) | coder(O, 150K) → reviewer(O, 50K) | 선행 대기 | `back/api/src/modules/support*/**`, `back/jobs/src/tasks/audit-anchor*` | SE-06 |
| SE-14b | 후속 | R2 Object Lock 앵커·owner "열람 기록" 화면·API | coder(O, 150K) → reviewer(O, 40K) | 선행 대기 | `back/api/src/modules/audit*/**`, `front/web/src/features/audit*/**` | SE-14a |
| SE-24 | 후속 | 서버 PDF(K8 2단계) | coder(S, 300K) | 결정 대기 | ARCHITECTURE 개정 후 | K8 |

done_when 추가·변경(초판 done_when에 더한다. 충돌하면 여기를 따른다)
- **SE-00**: 0025판 `device_enroll_progress·missing·activate`·0018판 `signature_immutable`을 표식·파기 참조 없는 판으로 되돌린 뒤에도 기존 기기 등록 테스트 통과, `internal_key_shred*` 정책 0개, 폐지 객체(schema §11-3 1차)가 `pg_catalog`에 0개, 해당 라우트·화면·잡 import grep 0, 남는 기기 폐기·세션 폐기 테스트 유지(R-11), 스테이징에서 로그인·기기 목록·고객 화면이 열린다(재입력 표시 없음).
- **SE-04**: 초판 "전환기 기존 테스트 전부 통과"를 **삭제**한다. 대신 기기 래핑 DEK로 쓰기 시도는 `assert_dek_tenant`가 거부(테스트).
- **SE-07(B1·B2·S3)**: ① 다른 브라우저에서 기존 기기 id로 바인딩 시도 → `pending_device` 유지·403·감사 ② 증명 없이 `/devices/:id/use` → 403 ③ pending 세션의 전체값·읽기 API 403 ④ 관리자 초기화 → 대상 세션 전부 폐기·감사 `totp_reset`·본인 메일 ⑤ 초기화된 사용자: 등록 기기 증명 없이·관리자 코드 없이 재등록 시도 → 403, 관리자 코드는 1회용·만료(30분 [제안])·발급자 기록 ⑥ 두 탭 동시 refresh → 둘 다 세션 유지 ⑦ 새로고침 직후 refresh 성공(`/auth/session` 재조회) ⑧ 증명 누락 → 401·세션 유지, 불일치 → 폐기 ⑨ 절대 상한 7일 지난 세션 refresh 거부 ⑩ 다른 Origin·Origin 없는 POST 403, 예외 목록 외 경로 없음.
- **SE-08a**: 승인은 승인 기기 소지 증명 + TOTP 5분 없으면 거부, 승인된 기기도 **자기 세션 바인딩 증명** 뒤에만 active 세션(B1).
- **SE-08b**: TOTP 초기화·복구 재등록 뒤 첫 새 기기의 이메일 승인 → 거부, 비밀번호 재설정 24시간 안 거부, 조직 owner·admin 거부, 링크가 다른 기기를 승인할 수 없음.
- **SE-11(S4)**: 회전 중(옛·새 버전 공존) 같은 담당자 같은 주민번호 동시 삽입 2건 → 1건만 성공.
- **SE-15(S3)**: 탭 3개 동시 만료 → refresh 요청 1건, 나머지 탭은 공유 결과로 진행.
- **SE-20(S6)**: "0003·0012·0015·0017·0018·0025·0026·0028에서 만든 객체 중 schema §11-3 유지 목록 외 0개"를 역방향 검사.
- **SE-22(S5) 운영 오픈 게이트 체크리스트**: ① 법률 확인(제24조의2 주민번호 처리 근거·처리위탁·R2 국외 이전·안전성 확보조치·대외 문구) 사용자 완료 표시 ② SE-11 회전 잡 완료 ③ v1 약관 재동의 스테이징 확인 ④ K12 수단·KMS 키 정책 설정 실확인(osqtr 단독 배포 시도 실패) ⑤ N-SE3 결정 ⑥ SE-20(제거 2차) 완료 ⑦ SE-14a 완료. **운영 `customer_rrn_storage` 플래그는 기본 off, ①이 끝난 뒤에만 켜고 켤 때 감사**한다.
- **SE-23(단계 1)**: 초판 흐름에서 이메일 승인·13자리 저장 항목은 단계 2 점검(SE-08b·SE-12 done_when의 스테이징 점검)으로 옮기고, B1 시나리오(다른 브라우저에서 기기 id 바인딩 차단)·두 탭 refresh·관리자 초기화 → 관리자 코드 재등록을 추가.

마이그레이션 번호 [제안, 착수 시 Master 확정]: 0029 SE-00(제거 1차) → 0030 SE-04 → 0031 SE-07a → 0032 SE-07b(옛 함수 회수) → 0033 UX-42 → 0034 SE-11 → 0035 UX-44 → 0036 SE-20(제거 2차). (0029~0031 적용 완료, schema v1.4 §11-0)

병렬·충돌: 직렬 축 SE-02 → (SE-00 ∥ SE-03) → SE-04 → SE-07 → SE-08a → SE-15 → (SE-16 ∥ SE-17) → SE-23. SE-04 뒤 SE-06·SE-09 병렬(SE-21 선행), SE-06 뒤 SE-10. `modules/devices/**`: SE-00 → SE-07(`/use`만) → SE-08a → SE-08b 직렬. 나머지는 초판 규칙과 같음.

작업량(게이트 포함) [추정]
| 단계 | TASK | 토큰 |
|---|---|---|
| 1 MVP | SE-00~04·06·07·08a·09·10·15~17·19·21·23 (+SE-01·02 개정·재판정) | **약 6.4M** |
| 2 오픈 전 | SE-08b·11·12·13·14a·18·20·22 | **약 2.2M** |
| 합계 | | **약 8.4M**(검토자 7.8~8.3M 상단보다 약간 큼: B1·B2·S3 추가분 약 0.2M) |
| 후속(합계 밖) | SE-14·24 | 약 0.7M |
| 대체·상쇄(합계 밖, 신뢰 낮음) | UX-25·40·41 대체 약 1.2M, UX-27·42~45 축소 약 0.35M | 순증은 약 6.9M |

### (이력) SE 초판 — SE-02 반박 전. **사용하지 않는다**, 기준은 위 "SE v2". 초판 done_when·파일 영역은 v2가 "초판과 같음"으로 가리킬 때만 참조

원칙
- **확장 → 전환 → 제거**(schema §11-0). main 일자 운영이라 커밋마다 CI가 초록이어야 하고 스테이징은 main마다 자동 배포된다. 옛 객체는 SE-20에서만 지운다. 각 TASK는 **자기가 깨뜨린 테스트를 같은 TASK에서 고친다.**
- 모든 구현 TASK는 AGENTS §8 게이트(coder → debugger 실행 → reviewer 독립 판정 → UI는 web-tester → Master 커밋). 아래 "담당" 칸에 게이트 워커와 토큰을 모두 적었다. 등급 H/S/O, 토큰은 읽기 포함 대략치.
- **공통 done_when**: ① `pnpm lint·format:check·typecheck·test` 초록 ② 실 PG(CI db-postgres 잡) 초록 ③ `audit:verify` 0 종료 ④ OpenAPI 스냅샷 변경은 의도한 것만 ⑤ 해당 흐름이 **스테이징(bozone.subpa.kr)에서 실점검 통과**(서버 TASK는 debugger가 스테이징 API로, UI TASK는 web-tester) ⑥ 평문이 로그·오류 응답에 없음(로그 grep 테스트).

| ID | 제목 | 담당(모델·토큰) | status | 파일 영역 | 선행 |
|---|---|---|---|---|---|
| SE-01 | 결정 기록: D-060·D-061, D-057~059 서버판, schema §11, 이 TASK 표 | architect(O, 150K) | **완료(검토 대기)** | `plan/{decisions,schema,tasks}.md` | 사용자 결정 |
| SE-02 | **반박 검토**: D-060·D-061·D-057 서버판(F1~F5 재판정, M1~M8 반영 확인), schema §11 | reviewer(O, 150K) | 착수 가능 | `review/**` | SE-01 |
| SE-03 | KEK 공급자(AWS KMS 어댑터·로컬 파일)·테넌트 DEK/색인 키 서비스·캐시(TTL 5분·0 채움)·EncryptionContext·**AAD 기반 DEK 선택**·운영 로컬 KEK 기동 거부(M2) | coder(O, 350K) → debugger(S, 80K) → 반박(O, 120K) | 선행 대기 | `back/api/src/{adapters/kms/**,auth/key-provider.ts,keys.ts}`, `back/api/src/modules/sensitive/keyring*`, `back/api/src/config.ts`(공유, 이 TASK만), `packages/shared/src/crypto-ports/index.ts`(공유 export — Master 알림) | SE-02 |
| SE-04 | 마이그레이션 0029(확장): `data_key` 테넌트 키화, `assert_dek_tenant`(전환기 옛 분기 유지), field type 9·252, `file_object.file_key_enc`, `sigreq_submit` 서버 암호화 경로 | coder(O, 450K) → debugger(S, 100K) → 반박(O, 150K) | 선행 대기 | `back/db/migrations/0029_*.sql`, `back/db/test/**` | SE-02 (∥ SE-03) |
| SE-05 | 마이그레이션 0030(확장): 세션 정책 `auth_session_admit`, refresh challenge, `device_email_approval`, TOTP 초기화·복구 재등록 함수, `revoke_reason` 값, 기기 등록 함수 단순판 | coder(O, 300K) → debugger(S, 60K) → 반박(O, 120K) | 선행 대기 | `back/db/migrations/0030_*.sql`, `back/db/test/auth*`·`m9-device*` | SE-04(번호 직렬) |
| SE-06 | `modules/sensitive` 단일 암·복호화 경로 + 고객·계좌·청구·당사자 평문 입출력, 마스킹 응답, `sensitive_full_view` 감사, K7 게이트 훅, 로그 위생(zod·DB detail·`err.cause`), `decryptField` import 한정 lint | coder(O, 500K) → debugger(S, 120K) → reviewer(O, 120K) | 선행 대기 | `back/api/src/modules/{sensitive,customers,claims,claim-parties}/**`, `back/api/src/logging.ts`, `tooling/eslint/**`(공유 — lint 규칙 한 줄, Master 알림) | SE-03, SE-04 |
| SE-07 | 인증 API(D-061): 쿠키 `__Host-at` 14분·`__Host-rt` 1일, Bearer 폐지, `/auth/session`, 로그인 TOTP 필수·등록 모드(QR)·복구 코드 10개, 복구 코드 → 재등록, owner·admin 초기화(+재등록 전 이메일 확인), 전 비안전 메서드 Origin 검사 훅, 동시 세션 K5, refresh 소지 증명(M3) | coder(O, 400K) → debugger(S, 100K) → 반박(O, 150K) | 선행 대기 | `back/api/src/auth/**`, `back/api/src/modules/auth/**`, access 검증 플러그인 파일(착수 시 위치 확인 후 Master 보고) | SE-05 |
| SE-08 | 기기 API: `devices/enrollment.ts` 축소(요청·기존 기기 승인(소지 증명+TOTP)·폐기·목록, HPKE challenge 유지 M5), 이메일 승인(TOTP·24시간·조직 owner·admin 금지), 상한 3, 승인 대기 세션 = 승인 API 외 전부 403, `modules/key-loss/**` 라우트 해제 | coder(O, 350K) → debugger(S, 60K) → 반박(O, 120K) | 선행 대기 | `back/api/src/modules/{devices,key-loss}/**` | SE-05, SE-07 |
| SE-09 | 파일 서버 발급 키: 업로드 전 파일 키 발급(1회용·만료), 다운로드 키(K7·감사), 첨부·서류·동의 증빙 공통 | coder(O, 300K) → debugger(S, 60K) → reviewer(O, 80K) | 선행 대기 | `back/api/src/modules/files/**` | SE-03, SE-04 |
| SE-10 | 서명 링크 서버판: 고객 평문 제출 → api 암호화·commitment 계산, **고객 화면 민감 값 비노출**(M6) 응답 스키마 고정 | coder(S, 250K) → reviewer(O, 80K) | 선행 대기 | `back/api/src/modules/signing*/**` | SE-06 |
| SE-11 | D-057 서버판 서버: 0032(§11-4), `customer_rrn_set`·`customer_rrn_dedup`·DB 쿼터·집계 감사, 동의 강제·철회 즉시 삭제(7B), 색인 키 **회전 잡**(운영 오픈 전 필수, F5), 일괄 등록 경로 | coder(O, 450K) → debugger(S, 80K) → 반박(O, 150K) | 선행 대기 | `back/db/migrations/0032_*.sql`, `back/api/src/modules/customers/**`(SE-06 뒤 직렬), `back/jobs/src/tasks/rrn-index*`, `packages/shared/src/{codes,consents,customers}/**`(공유) | UX-42(번호·`customer_consent_valid`), SE-06 |
| SE-12 | D-057 front: RrnInput 저장 연결(평문 전송), 중복 인라인 Notice(같은 담당자 차단·다른 담당자 경고), 전체값 열람 step-up(TOTP 5분)·10초 재마스킹 | coder(S, 300K) → web-tester(S, 50K) | 선행 대기 | `front/web/src/features/customers/{create,detail}/**`(UX-22·23·SE-17 뒤 직렬) | SE-11, SE-17, UX-22, UX-23 |
| SE-13 | jobs: `key-shred` 제거, KEK 재래핑 잡, 테넌트 해지 파기 잡, 동의 만료 13자리 삭제 일일 작업 | coder(S, 250K) → debugger(S, 60K) | 선행 대기 | `back/jobs/src/tasks/**`(SE-11의 `rrn-index*` 제외) | SE-04, SE-03 |
| SE-14 | 감사 체인 외부 앵커(R2 Object Lock 또는 owner 메일) + `support_access_grant` 연동(grant 없는 지원 세션의 sensitive 호출 거부) + owner "열람 기록" API | coder(O, 300K) → reviewer(O, 80K) | 선행 대기 | `back/jobs/src/tasks/audit-anchor*`, `back/api/src/modules/{support*,audit*}/**` | SE-06 |
| SE-15 | front 기반 전환: keystore 축소(기기 ECDH 키 + HPKE challenge 개봉 + 파일 키 암·복호화만), `enroll/{crypto,rewrap}` 제거, 토큰 메모리 보관 제거·쿠키 세션·`/auth/session`, RTK baseQuery, refresh 소지 증명 헤더, `generated.ts` 재생성 | coder(O, 400K) → reviewer(O, 100K) | 선행 대기 | `front/web/src/platform/**`, `front/web/src/state/sessionSlice.ts` | SE-07, SE-08, SE-09 |
| SE-16 | front 보안 화면(UX-25 흡수): 로그인 TOTP·첫 등록 QR(UX-15)·복구 코드 표시·복구 재등록, 승인 대기 화면, 기기 목록·이름·폐기·승인, 이메일 승인 페이지(TOTP 입력), 조직 관리의 OTP 초기화, `features/key-loss/**` 삭제, Witness 화면 삭제 | coder(S, 450K) → web-tester(S, 80K) | 선행 대기 | `front/web/src/features/{auth,devices,security,key-loss}/**`, `features/org/components/OrganizationPanel.tsx`, `pages/{login*,device-approve*}`(라우트 추가는 Master 보고) | SE-15, UX-15 |
| SE-17 | front 업무 경로 평문 전환: customers·claims·delivery·sign·PDF 1단계(api 평문 데이터 → 브라우저 PDF) + 화면 문구(M7 front 목록 10여 곳) | coder(S, 450K) → web-tester(S, 80K) | 선행 대기 | `front/web/src/features/{customers/{api,flows}.ts,customers/components/**,claims/**,delivery/**,sign/**}`(UX-22·23·24 뒤 직렬, Q-SE1) | SE-15, SE-06, SE-09, SE-10 |
| SE-18 | 대외 문서·법률 문구(M7·M8): `data/legal/{planner_terms,privacy_policy,processing_entrustment}` v1 초안 + 0027 재동의 흐름 확인, `features/legal/model/index.ts` 문구, `SPECS.md`·`plan/scope-draft.md` 문구(Master 반영), `docs/api/**`(devices.md 재작성, D-055·witness 절 삭제, auth 쿠키·TOTP), api 주석 | doc(S, 200K) → 사용자 법률 확인(K9) | 선행 대기 | `data/legal/**`, `docs/api/**`, `front/web/src/features/legal/model/**`, `SPECS.md`(공유, Master) | SE-01(초안), SE-07·08 API 확정(docs/api) |
| SE-19 | 테스트 기반: `back/api/test/support.ts`의 `wrapDek`·HPKE 기기 등록 헬퍼 → 서버판 헬퍼(쿠키 로그인·TOTP·기기 승인), 약 25개 테스트(documents·files·signature-stroke·claim-pdf-documents·idempotency/*·characterize/{sensitive,signing,devices}) 이전, **characterize 기준선 재설정은 Q-SE2로 Master 결정 후**, 최종 회귀 | debugger(S, 400K) | 선행 대기(헬퍼는 SE-07 직후 착수, 최종 회귀는 SE-20 전) | `back/api/test/**`, `test/**` | SE-07(헬퍼), SE-06~10(이전) |
| SE-20 | 제거(contract): 0034(schema §11-3 목록), crypto-core `wrapDek`·`unwrapDek`·`rewrapDek`·`data-key` 래핑 제거(`hpke.ts`는 challenge용 유지), shared crypto-ports 정리, `modules/key-loss/**`·`devices` 증인 코드 삭제 | coder(O, 250K) → debugger(S, 60K) → 반박(O, 100K) | 선행 대기 | `back/db/migrations/0034_*.sql`, `packages/crypto-core/**`, `packages/shared/src/crypto-ports/**`(공유), `back/api/src/modules/{key-loss,devices}/**` | SE-08, SE-13, SE-15~17, SE-19(이전 완료), UX-44 |
| SE-21 | 스테이징 전환: DB 초기화·R2 스테이징 객체 삭제·재가입 절차, 로컬 마스터키 파일 비밀 추가, compose `key-shred` 제거, 런북 "스테이징 실데이터 금지"(M2) | devops(S, 120K) | 선행 대기 | `infra/**`, `docs/infra/**` | SE-03, **SE-06 커밋 직전에 실행**(첫 평문 경로가 스테이징에 올라가기 전) |
| SE-22 | 운영 준비(오픈 게이트): KMS 키(서울)·키 정책(api 주체만·EncryptionContext·`aws:SourceIp`·관리 주체 분리·삭제 대기 30일), CloudTrail→알람(키 정책 변경·Decrypt 빈도), IAM 키 주입, **운영 배포 워크플로 + K12 승인 게이트(N-SE1 방식)**, 승인자 체크리스트, 운영 비밀 분리 | devops(S, 200K) → 반박(O, 100K) | 결정 대기(N-SE1·N-SE2·사용자 할 일) | `infra/aws/**`, `.github/workflows/deploy-prod.yml`(CI 공유, Master), `docs/infra/**` | SE-03, 사용자 할 일 ①~⑥ |
| SE-23 | 스테이징 보안 흐름 실점검 | web-tester(S, 250K) | 선행 대기 | `test/web/se/**` | SE-16, SE-17, SE-12, SE-20, SE-21 |
| (후속) SE-24 | 서버 PDF 생성(K8 2단계, `front/pdf` 이동 = ARCHITECTURE 개정) | coder(S, 300K) | 결정 대기(팩스 API·OCR 시점) | ARCHITECTURE 개정 후 | K8 |

done_when(SE, 공통 위에 더함)
- **SE-02**: D-057 F1~F5 각각 "해소/남음/새 위험" 판정과 근거, M1~M8 반영 여부 표, PASS/FAIL. 이전 판정에 동조하지 않음.
- **SE-03**: KMS 어댑터는 가짜 KMS로 EncryptionContext 불일치 거부 테스트, `NODE_ENV=production` + 로컬 KEK면 기동 실패 테스트, 봉투 AAD의 tenant와 세션 tenant가 다르면 복호화 전 거부·감사 테스트, 캐시 만료 시 Buffer 0 채움 테스트. 스테이징에서 로컬 KEK로 기동.
- **SE-04·05·11·20(마이그레이션)**: PGlite + 실 PG 통과, 확장 마이그레이션 적용 뒤 기존 테스트 전부 통과(전환기 호환), 새 DEFINER 함수 `search_path` 고정·PUBLIC EXECUTE 회수 검사, RLS 격리 테스트(다른 테넌트 DEK로 쓰기 거부). SE-11: bz_app이 `rrn_bidx` SELECT·UPDATE 시 권한 오류, 쿼터 초과 거부(재시작 뒤에도 유지), assistant 낮은 한도, 철회 즉시 NULL. SE-20: §11-3 객체가 `pg_catalog`에 0개, 남은 코드에서 참조 grep 0.
- **SE-06**: 고객·청구 저장 → DB에 평문 없음(암호문 열만), 응답 기본 마스킹, TOTP 5분 지난 세션의 전체값 요청 403 `mfa_stale`, assistant 전체값 403, lint로 `decryptField` 다른 모듈 import 실패. 스테이징 API로 등록·열람 확인.
- **SE-07**: 쿠키 속성(`__Host-`·HttpOnly·Secure·SameSite=Strict·Max-Age 840/86400) 테스트, Bearer 헤더 무시, 다른 Origin·Origin 없는 POST 403(전 라우트 표본), GET 상태 변경 없음, TOTP 없는 로그인 불가·미등록자는 등록 모드 외 API 403, 복구 코드 1회용·재등록 강제, 초기화 권한 규칙(자기·admin→owner 거부), 세 번째 기기 로그인 시 가장 오래된 세션 폐기, 소지 증명 없는 refresh 거부·세션 폐기. 스테이징에서 실제 쿠키로 로그인·갱신.
- **SE-08**: 승인 대기 세션이 고객 목록 등 읽기 API 403, 이메일 승인: TOTP 없음 거부·재설정 24시간 안 거부·조직 owner·admin 거부·링크가 다른 기기 승인 불가, 4번째 기기 거부.
- **SE-09**: 파일 키 재사용·만료 후 업로드 거부, 다운로드마다 감사, 50건×20MB 업로드가 Lightsail 대역폭을 쓰지 않음(직접 업로드 유지).
- **SE-10**: 고객 링크 응답 스키마에 주민번호·계좌·진료 필드 없음(스냅샷), commitment 서버 계산이 0023 트리거와 일치.
- **SE-13·14**: 잡 단위 테스트 + 스테이징 1회 실행 기록. SE-14: 앵커 이후 감사 행 변조 시 검증 실패.
- **SE-15~17(UI)**: UX 공통 done_when과 같음(CSP 위반 0, 스테이징 실점검). SE-15: `localStorage`·`sessionStorage`·JS 메모리에 토큰 없음. SE-17: M7 front 목록 문구 grep 0("서버는 원문을 볼 수 없습니다" 등).
- **SE-18**: 금지 문구 grep 0(`data/legal`·`docs`·`SPECS.md`), v1 동의서 재동의 흐름 스테이징 확인, **법률 확인은 사용자 완료 표시 전까지 운영 오픈 불가**.
- **SE-19**: 옛 HPKE 래핑 헬퍼 import 0, 테스트 수가 줄면 줄어든 이유 목록(삭제된 기능)과 남는 기능(기기 폐기·세션 폐기) 커버리지 유지 근거(반박 R-11).
- **SE-21**: 스테이징 초기화 뒤 가입→TOTP→기기→고객 저장이 스테이징에서 동작, 마스터키 파일 권한 0400·uid 10001.
- **SE-22**: 운영 KMS로 api 기동·암복호화 스모크, SourceIp 밖에서 Decrypt 거부 확인, 알람 테스트 메일 수신, **승인 없는 운영 배포 시도가 막히는 것을 실제로 확인**(osqtr 단독 시도), 비밀이 스테이징·CI에서 접근 불가.
- **SE-23**: 가입→QR 등록→복구 코드 저장→로그아웃→로그인(TOTP)→다른 브라우저 로그인 = 승인 대기(읽기 차단)→기존 기기 승인→세 번째 브라우저 로그인 시 가장 오래된 세션 종료 알림→이메일 승인(TOTP 입력, 비밀번호 재설정 직후 거부)→고객 13자리 저장·중복(같은 담당자 차단·다른 담당자 경고)→전체값 열람 step-up(5분 경과 후 재요구)→서명 링크(민감 값 비노출)→청구·첨부 업로드/다운로드→PDF→admin OTP 초기화→재등록(이메일 확인)→다른 Origin POST 403, 쿠키 속성 확인. 콘솔·CSP 오류 0, 결과 `test/web/se/`.

병렬·충돌 영역
- 직렬 축: SE-01 → SE-02 → (SE-03 ∥ SE-04) → SE-05 → SE-07 → SE-08 → SE-15 → (SE-16 ∥ SE-17) → SE-20 → SE-23.
- SE-04 뒤 병렬: SE-06(SE-03 필요)·SE-09·SE-13(파일 영역 분리: `modules/{sensitive,customers,claims,claim-parties}` / `modules/files` / `back/jobs`). SE-10·SE-14는 SE-06 뒤 병렬.
- 마이그레이션 번호 직렬: 0029 SE-04 → 0030 SE-05 → 0031 UX-42 → 0032 SE-11 → 0033 UX-44 → 0034 SE-20.
- `back/api/src/modules/customers/**`: SE-06 → SE-11 직렬. `front/web/src/features/customers/**`: UX-21/22/23 → SE-17 → SE-12 직렬. `features/claims/**`: UX-24 → SE-17 → UX-43(gate) 직렬.
- 공유 파일: `config.ts`(SE-03만), `tooling/eslint/**`(SE-06), `packages/shared/src/crypto-ports`(SE-03·SE-20, Master 알림), CI·`deploy-prod.yml`(SE-22만), `SPECS.md`(Master).
- 동시 실행 3개 이하(AGENTS §10).

작업량(대략, 게이트 포함, 재작업 여유 별도) [추정]
| 묶음 | TASK | 토큰 |
|---|---|---|
| 전환 핵심(반박 5.5~6.5M 범위에 대응) | SE-01~04·06·08~10·13~15·17~21·23 | **약 6.6M** (확장·제거 분리로 반박 추정 상한보다 약간 큼) |
| D-061 인증 추가(쿠키 2개·TOTP 필수·복구·초기화·세션·K12 운영 게이트) | SE-05·07·16·22 | **약 2.0M** (UX-25 150K 흡수 포함) |
| D-057 서버판(UX-40·41 대체) | SE-11·12 | **약 1.0M** (대체한 UX-40·41 약 1.05M과 비슷, 순증 0) |
| 상쇄(별도 표기, 신뢰 낮음) | UX-25 흡수, UX-27·42~45 축소, D-055 후속·N29~N31 소멸 | **약 −0.5M** |
| **순증(기존 계획 대비)** | | **약 8.1M** (SE 합계 약 9.6M − 대체·상쇄 약 1.5M) |

질문(Master 확인)
| # | 내용 | 추천 |
|---|---|---|
| Q-SE1 | UX-22·23·24(화면 개편)와 SE-17(평문 전환)이 같은 파일이다. 어느 쪽을 먼저 하나 | **UX 먼저**(새 암호 코드를 넣지 않는 조건). SE-17은 SE-15까지 백엔드 축이 끝나야 하므로 UX를 그만큼 막을 이유가 없다. 영향 평가의 "SE 먼저"를 이 근거로 바꾼다 |
| Q-SE2 | `characterize/{sensitive,signing,devices}` 테스트는 리팩터 기준선(REFACTOR_PLAN)이다. 기능이 바뀌므로 기준선을 다시 찍을지 | 다시 찍는다. 단 REFACTOR_PLAN 해당 절에 "D-060으로 기준선 교체"를 기록(architect, 별도 TASK 없이 SE-19 착수 전) |
| Q-SE3 | 전환 중 스테이징 프런트의 민감 흐름이 일시적으로 깨질 수 있다(main 자동 배포). 허용하나 | 허용(합성 데이터). SE-06~SE-17 사이 스테이징 점검은 해당 TASK 흐름만 본다 |

### 사용자가 직접 할 일 (SE v2 기준, 유효)
| # | 할 일 | 필요한 TASK | 시점 |
|---|---|---|---|
| ① | **결정**: N-SE1(K12 강제 수단). 저장소는 개인 계정 비공개이고, 브랜치 보호 API가 "Upgrade to GitHub Pro"로 응답한다(현재 Free로 보임). 선택지: (가) GitHub Pro로 올려 `release` 브랜치 보호 (나) Team 조직으로 저장소 이전 후 브랜치 보호 (다) 2인 서명 태그 + 운영 서버 pull(`git verify-tag`, 플랜 무관). 어느 쪽이든 KMS 키 정책 관리 주체를 승인자에게 두는 보조 통제를 함께 둔다 — decisions D-060 ⑪ | SE-22 | SE-22 착수 전 |
| ② | **승인자 지정**(N-SE2): osqtr가 아닌 1인. 그 사람의 GitHub 계정을 저장소에 초대하고 2단계 인증을 켜게 한다 | SE-22 | SE-22 착수 전 |
| ③ | **GitHub 설정을 직접 한다**(관리자 권한): A안이면 `release` 브랜치 보호(승인 1 필수, 최근 push 승인 필요, 관리자 우회 금지), 운영 Environment와 배포 브랜치 제한, 운영 비밀(배포 SSH 키·KMS 자격) 등록. B안이면 Environment required reviewers + prevent self-review | SE-22 | devops가 절차서를 준 뒤 |
| ④ | **AWS 계정 준비**: 루트 계정 MFA와 오프라인 보관, 서울 리전 KMS 키를 만들 IAM 관리자 자격(devops 작업용, 작업 뒤 회수), 결제·예산 알림 | SE-22 | 운영 오픈 전 |
| ⑤ | **운영 서버 고정 IP 확정**(KMS 키 정책 `aws:SourceIp`용)과 api 런타임 IAM 사용자 액세스 키 발급 승인 | SE-22 | 운영 오픈 전 |
| ⑥ | **외부 알림 메일 주소** 지정(KMS 키 정책 변경·키 삭제 예약·Decrypt 이상 빈도 알림을 받을 곳, 운영 서버와 다른 계정) | SE-22 | 운영 오픈 전 |
| ⑦ | **법률 확인 의뢰**(K9, 운영 오픈 게이트): 대외 문구·약관 v1·재동의, 처리위탁 근거, 주민번호 13자리 운영 저장(2B), 철회 시 청구 사본 보관(7B), R2 국외 이전 고지, D-058 필수 동의 표, 안전성 확보조치 충족 | SE-18, 운영 오픈 | 운영 오픈 전 |
| ⑧ | **결정**: N-SE3(EC2 이전 시점), N-SE5(개인 owner OTP 전부 분실 시 절차), N-SE6(이메일 승인 금지를 조직 owner·admin에만). N-SE4는 Master 결정(7일)으로 종결 — decisions D-060 ⑪·D-061 | SE-07·08b·22 | SE-07 착수 전(N-SE5·6), 운영 오픈 전(N-SE3) |
| ⑨ | **스테이징 초기화 동의**(계정 재가입 필요)와 홈 서버 비밀 디렉터리에 로컬 마스터키 파일 배치(devops가 명령을 준다) | SE-21 | SE-06 커밋 전 |
| ⑩ | **확인**: 운영 DB·운영 R2 버킷을 이미 만들었는지, 실고객 데이터를 넣은 적이 있는지(없으면 이전 도구 불필요) | SE-21·22 | 바로 |
| ⑪ | Cloudflare에서 감사 앵커용 R2 버킷(Object Lock) 생성 또는 owner 메일 앵커 선택 | SE-14 | SE-14 착수 전 |

## 3. 병렬 묶음과 lockfile 슬롯

### lockfile 슬롯 대기열 (한 번에 하나, 앞이 머지되기 전에 다음 시작 금지)
(TASK-004 완료로 슬롯 해제) 1. TASK-019 → 2. TASK-030 → 3. TASK-078 → 4. TASK-050 → 5. TASK-014 → 6. TASK-020 → 7. TASK-021 …
순서는 의존성(019·030은 암호화·트랙 E의 기반)에 따른 권고이며 Master가 바꿀 수 있다. 의존성을 추가하지 않는 TASK(문서·조사·PoC·마이그레이션 SQL)는 슬롯과 무관.

### 병렬 묶음
| 묶음 | 동시 실행 TASK | 조건 |
|---|---|---|
| **W0 (지금, Docker 불필요)** | 019(슬롯) · 004b · 004c · 002b 하네스 보강 · (사용자 협조 시) 002b 실기기·071b·102b·103b | 위 §1. 004b(`eslint` 설정·`tooling/**`)와 004c(`.github/workflows/**`)와 019(`packages/shared/**`)는 파일 영역이 분리됨 |
| **W1** | 030(슬롯) · 097 준비(020 이후 확정) · 002b/071b 결과 정리 · 시드 형식 논의 | 019 머지 후 |
| **W2** | 078(슬롯) · 032(019·030 후) · 050 데이터 형식 · 051 수집 시작 | 암호화 코어와 데이터 수집은 파일 영역이 다름 |
| **W3 (환경 해소 후)** | 003 → 010 → 011 → 012 → 036 → 013(`packages/db` 직렬) 병행: 014·015 코드 작성, 018 | PG 필요 |
| **W4** | 020 · 021 · 031 · 015/016/033 통합 테스트 | web 골격 후 키스토어 |
| **W5** | 040(db) · 041 · 042 · 046 · 044 · 060 | 046은 030·031·033 후 |
| **W6** | 052(db) · 061(db) · 062 · 063 · 064 · 065 · 078 | db 직렬 |
| **W7** | 070 · 072(N28 후) · 074 · 075 · 077 · 080 · 081 · 083 | |
| **W8** | 090 · 092 · 094 → 093(N34 후) · 099 · 095(034 후) | |

연결(wiring): `apps/web` 라우트·`apps/api` 모듈 등록 같은 진입점 수정은 마일스톤 끝에 Master가 지정한 한 워커가 연결 TASK로 처리한다. 각 TASK가 진입점 수정이 필요하면 멈추고 Master에게 보고한다.

## 4. 질문·가정 (Master 확인 요청)

| # | 내용 | 영향 |
|---|---|---|
| Q-P1 | (v0.1) RLS 증분 적용 → **해소**: schema v0.5 §7이 증분 적용으로 개정. 010·012·036·040·061이 따름 | - |
| Q-P2 | (v0.1) 문자/알림톡 벤더 결정 항목 → **해소**: N35로 등록됨 | 076 |
| Q-P3 | (v0.1) `test/poc/**` workspace 제외 → **해소**: `pnpm-workspace.yaml`이 `apps/*`·`packages/*`만 포함(PoC는 `--ignore-workspace`). 단 `test/harness/**`(TASK-018)에 의존성이 생기면 별도 workspace 편입 여부 필요 | 018 |
| Q-P4 | E9 대안(`ref.claim_line_policy`) 확정 여부. 이 계획은 E9 없이 진행 | 060·061 |
| Q-P5 | TASK-072 파일 영역은 N28에 따라 `apps/web`(A) ↔ 서버(B). 현재 A 가정이며 확정 전 구현 금지 | 072 |
| ~~**Q-P6**~~ | **해소(2026-11-18, D-025)**: 로컬·단위 PGlite + CI postgres:17 잡(TASK-004d, TASK-014 착수 전 게이트) | 003, 010~013, 018, 036, 040, 052, 061, 080, 090, 092 |
| **Q-P7** | **N38로 이관(추천 A)**: crypto-worker 프로세스 제거, api 내 `modules/sensitive`로 축소, `bz_crypto` 역할 유지. 사용자 결정 전까지 확정 표기 안 함. 010 done_when·090 엔트리포인트·093 하드닝·민감 경로 파일 영역(`apps/api/src/modules/sensitive/**`)이 이 추천안을 전제로 갱신됨 | 010, 090, 093, 004b(R9) |
| Q-P8 | TASK-078(pdf 패치 고정)은 N28과 무관하게 착수 가능하다고 판단했다(Node·브라우저 바이트 동일). N28이 B(서버)로 가도 같은 모듈을 쓸 수 있음. 이견 있으면 Master가 보류 | 078 |
| Q-P9 | N29(다중 기기) 잠정 기준 'A: 기기별 키쌍 + DEK 다중 래핑'이 TASK-030·036 설계에 이미 반영됨. N29가 B/C로 결정되면 030·036 재작업 범위가 커진다(036이 더 크다). 030·036은 A로 진행해도 되는지 Master 확인 | 030, 036, 038 |
| 가정 | 일정·공수는 적지 않았다. D-024 순증 공수는 scope-draft §5-10-5(+7~17일 [추정])를 따른다 | - |
| 가정 | 알고리즘(ECDH P-256, HKDF, AES-GCM, HPKE base 호환)·토큰 TTL·기기 상한은 모두 decisions D-024의 [제안]이며 확정이 아니다 | 030, 015, 038 |
