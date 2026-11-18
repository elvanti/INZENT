# TASK-036 M2 키·토큰 테이블 — 설계

날짜 2026-11-18 · 브랜치 `feat/TASK-036-m2-keys`(TASK-012 위) · 파일 `0003_m2_keys.sql` · 검증 PGlite

## 의도
D-024(기기 보관 키) 키 계층의 DB 쪽: 사용자 키 세대·기기 공개키·기기 등록·DEK·기기별 래핑본·refresh 토큰. 서버는 개인키·평문 DEK를 보지 않는다. DB가 **래핑 규칙을 제약·트리거로 강제**해 API 실수로 '읽을 수 없는 DEK'나 '남의 기기로 래핑된 DEK'가 생기지 않게 한다.

## 범위
key_generation, device_key, device_enrollment, data_key, app.wrap_recipient, data_key_wrap, app.enc_dek_id(), refresh_token, sensitive_reentry, auth_session.device_key_id FK, app.recipient_keys().
보류: 기기 상한 트리거(N29 미결 '활성 3대 [제안]') — 결정 후 한 줄 추가.

## 강제 규칙 (done_when 대응)
| 규칙 | 방법 |
|---|---|
| data_key_wrap = DEK × 기기당 1행 | PK(data_key_id, device_key_id) |
| 래핑 대상 기기 = DEK 소유자의 **같은 세대 active 기기**, alg 일치 | BEFORE INSERT 트리거(불일치 시 오류) |
| 새 DEK는 소유자 현재 세대 **active 기기 전부**에 래핑 | DEFERRABLE INITIALLY DEFERRED 제약 트리거(커밋 시 검사) — 한 트랜잭션 제출(§4-1 v0.5) |
| DEK 세대 = 소유자 현재 세대 | data_key BEFORE INSERT 트리거 |
| key_generation 전이 표 외 변경 거부 | BEFORE UPDATE 트리거: active→loss_pending, loss_pending→active(유예 중 취소), loss_pending→shredding, shredding→shredded. 그 외(되돌리기·건너뛰기)·user_id/generation 변경 거부 |
| 기기 폐기 시 그 기기 래핑본만 삭제, DEK·암호문 유지 | device_key status→revoked AFTER UPDATE 트리거가 data_key_wrap DELETE(crypto-shred) |
| enc_dek_id()가 봉투에서 dek_id를 읽음 | crypto-core 골든 벡터(`golden-envelope-v1.json`)의 envelope → dataKeyId 일치 |
| refresh 재사용 탐지 계열 | session_id(계열) + parent_id, refresh_one_live |
| alg NOT NULL + 허용값 CHECK | device_key·data_key_wrap 둘 다(알고리즘 추가 = CHECK 한 줄) |

## 접근 권한
- key_generation·device_key·device_enrollment: 본인만(self_only, §4). bz_app SELECT·필요 열 INSERT/UPDATE. 상태 전이는 트리거가 검사.
- data_key: tenant_isolation + 소유자 본인 또는 assistant 대리 입력 시 owner = 배정 planner(INSERT 정책). bz_app SELECT·INSERT.
- data_key_wrap: bz_app **INSERT만**(브라우저가 만든 래핑본 제출, 제출 주체 = DEK 소유자 본인 또는 배정 assistant — 다른 구성원의 (DEK,기기) 자리 선점 차단), SELECT는 bz_crypto의 own_device_wrap 정책만(§4: app.device_id = 요청 기기, 기기 소유자 = 현재 사용자, active).
- refresh_token: 정책·GRANT 없음(DEFINER 함수 전용, TASK-015).
- sensitive_reentry: tenant_isolation, bz_app SELECT·resolved_at UPDATE, bz_jobs INSERT(덮어쓰기 잡).
- app.recipient_keys(owner) DEFINER: 소유자 현재 세대 active 기기 (id, alg, public_key). 호출자 = 본인 또는 같은 테넌트(현재 컨텍스트)의 활성 구성원일 때만. 고객 비대면 링크 경로는 TASK-075에서 별도 함수.
- withDevice: `app.device_id` GUC를 거는 방법 — withTenant에 선택 인자 `deviceId`(UUID 검사) 추가.
