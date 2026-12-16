# 팝빌 팩스 자동 전송

2026-12-04 결정: 팩스 업체는 팝빌. 청구서 PDF는 서버를 거치되 저장하지 않는다(AGENTS.md §5 예외).

## 흐름

1. 설계사가 청구 상세 ⑤ 발송에서 **팩스로 보내기**를 누른다(청구가 아직 `sending`이 아니면 2단계 인증 뒤 전송 시작).
2. 브라우저가 이 기기 키로 `fax_bundle` PDF를 복호화해 `POST /v1/claim-targets/:id/fax?requestNo=…`(본문 `application/pdf`)로 보낸다.
3. API가 확인한다.
   - PDF 해시가 생성본의 `pdf_sha256`과 같아야 한다.
   - 수신처는 청구 때 고정한 보험사 팩스(`fax_number_snapshot`)다. 사용자가 번호를 입력하지 않는다.
4. API가 `queued` 기록을 커밋한 뒤 팝빌에 넘긴다.

| 팝빌 응답 | 기록 상태 | API 응답 |
|---|---|---|
| 접수 | `sending` + 접수 번호 | 201 |
| 거절 | `failed`(재시도 가능) | 422 `fax_rejected` |
| 응답 없음 | `queued` 그대로 | 202 |

5. `jobs fax:poll`이 마지막으로 확인한 시각(처음이면 생성 시각)이 오래된 열린 기록(`queued`·`sending`)을 팝빌에 `requestNo`로 묻는다.
   - 끝난 기록은 `delivered`·`failed`와 결과 코드를 남긴다.
   - 과금 장수는 사용량(`fax_page`)으로 남긴다.
   - 팝빌에 15분 넘게 접수 기록이 없는 `queued`는 `failed`로 바꾼다.

결과 100만 수신 완료로 본다. 506·517은 과금 장수를 기록하고 수신 확인이 필요한 상태로 표시한다. 전송 기록에는 `failed`와 업체 코드를 남긴다. 보험사에 수신 여부를 확인한 뒤 받아 보지 못한 경우에만 다시 보낸다.

브라우저는 36자 UUID를 요청 번호로 쓴다. 같은 `requestNo`로 다시 요청하면 서버는 다시 보내지 않고 지금 상태를 돌려준다. 같은 번호는 팝빌의 `requestNum`으로도 쓴다.

## 켜기

2026-12-04 결정: **조직마다 자기 팝빌 키**를 쓴다. 개인 사용자(혼자 쓰는 계정)는 본인이 자기 키를 넣는다(같은 화면, 계정 단위 키). 조직 대표·관리자가 조직 관리 화면의 **팩스(팝빌)**에 한 번 넣으면 그 조직 구성원 모두가 그 계정으로 보내고, 요금도 그 계정에서 나간다. 설정이 없는 조직은 직접 발송만 보인다.

### 서버(한 번)

| 이름 | 값 |
|---|---|
| `BZ_FAX_CRED_KEY` | 조직 비밀 키를 감싸는 서버 키(32바이트 base64url). api와 jobs에 같은 값. 파일로 준다: `BZ_FAX_CRED_KEY_FILE=/run/secrets/fax_cred_key` |

- 없으면 팩스 자동 전송과 설정 화면이 꺼진다(설정 화면에 "이 서버는 쓰지 않습니다").
- 바꾸면 저장된 조직 설정을 열 수 없다(전송이 409 `fax_setting_broken`). 각 조직이 비밀 키를 다시 저장해야 한다.
- 예전 `POPBILL_*` 환경 변수는 쓰지 않는다.
- 배포 순서: 마이그레이션 0048(`app.tenant_fax_setting`) 먼저, 새 api·jobs 나중.
- 비밀 파일은 환경별 덮어쓰기 compose 파일(스테이징 `compose.staging.yml`, 운영 `compose.production.yml`)이 `api`·결과 확인 서비스에 붙인다. 기본 `compose.yml`에는 넣지 않는다(키 파일이 없는 환경의 배포를 막지 않게).

### 조직(설정 화면)

| 칸 | 값 |
|---|---|
| 연동 아이디 | 팝빌 LinkID |
| 비밀 키 | 팝빌 SecretKey. 저장 뒤에는 다시 보여 주지 않는다. 바꿀 때만 입력 |
| 사업자번호 | 연동 회원 사업자번호 10자리 |
| 발신번호 | 팝빌에 미리 등록한 발신번호. 등록하지 않으면 결과 코드 301 |
| 테스트 환경 | 기본 켜짐. 운영 전송은 끈다 |

- 저장할 때 서버가 팝빌 토큰을 받아 확인한다. 틀리면 422 `fax_setting_rejected`로 저장하지 않는다.
- 비밀 키는 `BZ_FAX_CRED_KEY`로 감싼 값만 DB에 둔다(KeyProvider 용도 `fax_credential`). 응답·로그·감사에 싣지 않는다.
- API: `GET·PUT·DELETE /v1/tenant/fax-setting`(권한 `tenant.settings` = 대표·관리자). 저장·삭제는 감사 `fax_setting`.
- `jobs fax:poll`은 조직마다 그 조직 설정으로 묻는다. 설정을 지운 조직의 열린 기록은 다시 저장할 때까지 그대로 둔다.

결과 확인은 호스트 cron이 부른다(`audit-verify`와 같은 방식). 주소는 `bz_jobs` `pg_hba`에 허용한 것을 쓴다. 다른 cron 작업과 겹치는 시각이면 주소가 충돌한다.

```sh
*/2 * * * *  docker compose ... --profile cron run --rm <fax-poll 서비스>   # 내부에서 jobs fax:poll 한 번
```

상주로 돌릴 때는 `jobs fax:poll --loop --interval 120`.

팝빌 쪽 준비(조직마다):
- 연동 회원 가입
- 팩스 서비스(scope 160) 신청
- 발신번호 등록
- 충전(테스트 환경은 테스트 포인트)

## 테스트 키를 받으면 확인할 것

문서 예시에서 미루어 정한 부분이다(`back/server-core/src/fax/popbill.ts` 주석).

- 토큰 서명 문자열의 forwardedIP 줄. `X-LH-Forwarded: *`를 보내고 `*`를 넣었다
- 운영 토큰 경로(`/POPBILL/Token`)
- 전송내역 응답이 배열인지
- 파일 크기 상한. 서버는 20MB까지 받는다

## 알려진 한계

- 팝빌에 넘긴 뒤 청구가 취소되면 이미 나간 팩스는 막지 못한다. `queued`였다면 취소 트리거가 기록을 `canceled`로 바꾼다.
- 웹훅은 쓰지 않는다. 결과는 `fax:poll` 주기만큼 늦게 보인다.
- 실패 사유 문구는 주요 결과 코드만 따로 있다(`front/web/src/features/delivery/model`). 나머지는 "팩스 전송에 실패했습니다"로 보인다.
