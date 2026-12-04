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

5. `jobs fax:poll`이 열린 기록(`queued`·`sending`)을 팝빌에 `requestNo`로 묻는다.
   - 끝난 기록은 `delivered`·`failed`와 결과 코드를 남긴다.
   - 과금 장수는 사용량(`fax_page`)으로 남긴다.
   - 팝빌에 15분 넘게 접수 기록이 없는 `queued`는 `failed`로 바꾼다.

같은 `requestNo`로 다시 요청하면 서버는 다시 보내지 않고 지금 상태를 돌려준다. 같은 번호는 팝빌의 `requestNum`으로도 쓴다.

## 켜기

환경 변수 4개가 모두 있어야 켜진다. 하나도 없으면 꺼지고(직접 발송만), 일부만 있으면 api·jobs가 시작하지 않는다.

| 이름 | 값 |
|---|---|
| `POPBILL_LINK_ID` | 팝빌 연동 아이디 |
| `POPBILL_SECRET_KEY` | 비밀 키. 파일로 준다: `POPBILL_SECRET_KEY_FILE=/run/secrets/popbill_secret_key` |
| `POPBILL_CORP_NUM` | 연동 회원 사업자번호 10자리 |
| `POPBILL_SENDER_NUMBER` | 팝빌에 미리 등록한 발신번호. 등록하지 않으면 결과 코드 301 |
| `POPBILL_TEST` | 기본 `true`(테스트 환경). 운영 전송은 `false`를 명시한다 |

비밀 파일은 환경별 덮어쓰기 compose 파일(스테이징 `compose.staging.yml`, 운영 `compose.production.yml`)이 `api` 서비스에 붙인다. 기본 `compose.yml`에는 넣지 않는다(키 파일이 없는 환경의 배포를 막지 않게, 양식 버킷 키와 같은 방식).

결과 확인은 호스트 cron이 부른다(`audit-verify`와 같은 방식). 주소는 `bz_jobs` `pg_hba`에 허용한 것을 쓴다. 다른 cron 작업과 겹치는 시각이면 주소가 충돌한다.

```sh
*/2 * * * *  docker compose ... --profile cron run --rm <fax-poll 서비스>   # 내부에서 jobs fax:poll 한 번
```

상주로 돌릴 때는 `jobs fax:poll --loop --interval 120`.

팝빌 쪽 준비:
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
