# R03b 재확인 — 변경 요청 상태로 병합된 PR (HEAD f351530, 2026-11-20, code-reviewer)

앱 연결 = apps/*/src 에서 import 하는가(grep 확인). 4개 PR 모두 `packages/shared/src/index.ts` 배럴에서 export 되므로 "앱 import" 는 없고 패키지 공개 API 로만 노출.

| PR | 지적 ID | 내용 | 현재 상태 | 근거 파일:줄 | 앱 연결 |
|---|---|---|---|---|---|
| #14 messaging | B1 | 정기 예약이 야간 광고 규칙 우회 | 미해소 | messaging/schedule.ts:16,44,66-73 (정기 회차에 isAd·야간 판정 없음; 'night' 키워드 0건) | 없음(apps src 0건). incubating 후보 [범위 추가 제안] |
| #14 | B2 | LMS/MMS 제목에 (광고) 미표기 | 미해소 | messaging/ad.ts:21-22 (본문 앞에만 접두; title 처리 없음) | 없음 |
| #16 crypto-ports | 차단 없음. 비차단 N1(DEK 폐기 테스트) | 테스트 부재 | 미해소 | crypto-core/test/field-crypto.test.ts: disposeDataKey 언급 0건(crypto-core.test.ts 에만 직접 호출) | 연결됨(api signing/sensitive/files) |
| #16 | N3 | createMemoryKeystore 가 주 진입점 export | 미해소(단 앱 오용은 없음) | crypto-core/src/index.ts:26-28; apps/*/src 에 createMemoryKeystore 사용 0건 | 연결됨 |
| #16 | N4 | shared 배럴 전체 의존 | 미해소(추정: 하위 경로 미추가) | crypto-core/package.json 의존 @bozone/shared; field-crypto.ts:15 | 연결됨 |
| #6 binder | 차단 없음. 비차단 5 | safeSrc 가 `//host` 통과 | 미해소 | binder/render.ts:31-32 (정규식 `\/` 접두) | 없음 |
| #6 | 3 | 렌더러(HTML/CSS 문자열)가 shared 에 존재 | 미해소 | binder/render.ts, css.ts (shared 안) | 없음. incubating 후보 |
| #9 insurer-portal | 차단 없음. 비차단 2 | 평문 http 링크·safeUrl 이 http 허용 | 미해소 | insurer-portal/data.ts (http:// 6건), portal.ts:48-49 | 없음. 데이터 출처 미확인(#1)도 그대로(추정: data.ts 에 항목별 출처 필드 없음) |

범위 결정(#6·#9 편입 여부)은 사용자 결정 사항이라 코드로 판정 불가.

## 이미 미해소로 확인된 5건 — 현재도 동일 여부
- #12 schedule B1(`N세` 오파싱): 동일. schedule/dates.ts:67 `AGE_RE=/(\d{2,3})\s*세/` 그대로. 앱 import 0.
- #15 silson-calc: 동일(추정: 세대 지원 3·4세대, 경고 문구 재확인 안 함). silson/ 는 apps/api·web src 에서 import 0.
- #17 consents B1(미래 grantedAt 유효): 동일. consents/status.ts 에 `granted_in_future` 없음, grantedAt<=now 검사 없음. 앱 연결됨(api consents routes, web customers/consents.ts).
- #19 rbac B1(admin member.manage 로 역할 부여 우회): 동일. rbac/authorize.ts 에 역할 부여 규칙 없음(grant 는 support 스코프뿐). 앱 연결됨(api customers/tenants/claims routes).
- #25 retention(법적 보존 보류 부재): 동일. RetentionHoldReason 에 legal hold 없음(retention/claims.ts:63). 앱 src import 0.

## 오픈 영향 요약 (오픈 경로에 걸리는 미해소 결함)
1. #17 consents 미래 시각 동의 유효 판정 — 앱 연결됨, 동의 검증 우회(청구 가능 판정). 최우선.
2. #19 rbac admin 권한 상승(역할 부여 규칙 부재) — 앱 연결됨. 소유자 전용 조치 우회 가능.
3. #16 N1(DEK 폐기 회귀 테스트 없음), N3(memory keystore export) — 앱 연결됨이나 현재 오용 없음, 위험은 낮음(비차단).
나머지(#14·#12·#15·#25·#6·#9)는 apps src 에서 import 하지 않아 오픈 경로 밖(shared 배럴 export 만). 활성 영향 없음. 앱에서 쓰기 전 수정하거나 incubating 으로 분리 권장.
