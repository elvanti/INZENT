# 공공데이터 주간 갱신

2026-12-12 결정: 서비스 안 검색은 DB(`ref.*`)에 담아 둔 자료에서만 찾고, 자료는 주 1회 공공데이터포털(data.go.kr) API로 갱신한다. 0066이 없앤 것은 검색 중 실시간 API 대체와 API 프로세스 안 동기화다.

## 무엇을 어떻게 받나

| 자료 | 받는 곳 | 바뀌는 표 | 최소 건수 |
|---|---|---|---|
| 병원·약국 기본목록 | 심평원 병원정보서비스·약국정보서비스 API | `ref.medical_facility` | 병원 1만·약국 5천 |
| 약 설명(e약은요) | 식약처 의약품개요정보 API | `ref.drug_info` | 1천 |

- 호스트 cron이 `jobs` 컨테이너(`public:refresh`, DB 역할 `bz_jobs`)를 한 번 띄운다. 받기 → 검사 → 한 트랜잭션에서 통째로 바꾸기 → 기록하고 끝난다. API 서버와 따로 돌아서 받는 동안의 메모리·지연이 검색에 닿지 않는다.
- 다 받지 못하면(중간 실패, 전체의 95% 미만, 최소 건수 미만) 바꾸지 않고 예전 자료를 그대로 둔다. 연결 실패·5xx는 쪽마다 3번까지 다시 받는다. 업체가 다른 쪽(응답의 쪽 번호가 다름)이나 이미 받은 줄만 있는 쪽을 주면 그 쪽을 다시 받고, 3번 모두 그러면 바꾸지 않는다(`<자료>_repeated_page`).
- 병원·약국은 지금 DB 요양기호의 80% 이상이 새 목록에 있어야 바꾼다. 세부정보·진료과목은 파일 자료라 요양기호로 붙기 때문이다(실패 원인 `facility_ykiho_mismatch`).
- 기록(`ref.public_file_import`): 성공하면 `source = 'api-<YYYYMMDD>'`(한국 날짜)·건수, 실패하면 `refresh_attempted_at`·`refresh_error`(원인 코드만). 처음 넣는 자료가 실패하면 기록 줄을 만들지 않는다.
- 진료과목·세부정보·질병코드·의약품 목록은 API로 다 받을 수 없어 계속 분기 파일이다(`data/public-reference/`, 배포의 `seed:import`).
- 배포의 파일 넣기는 API로 넣은 자료보다 오래된 파일을 다시 넣지 않는다(`api_newer`). 더 최근 파일을 커밋하면 그 파일이 들어간다. 파일 넣기와 주간 갱신은 자료마다 같은 잠금을 잡고, 파일 넣기는 그 잠금 안에서 버전을 다시 본다(처음 본 뒤 끝난 API 자료를 덮지 않게). 병원·약국 기본목록 파일도 지금 요양기호와 80% 미만으로 겹치면 넣지 않는다(`ykiho_mismatch`, 배포는 계속된다).
- 종료 코드: 둘 다 성공 0, 하나라도 실패 1. 결과는 stdout JSON 한 줄, 실패는 stderr에 원인 코드. 인증키·응답 본문은 어디에도 남기지 않는다.

## 남은 일: 서버 관리자(root)에게 (2026-12-14)

지금 상태: 인증키 비밀 파일은 스테이징에 넣었다. 자동 갱신은 아직 한 번도 돌지 않았다. 12-14에는 e약은요만 PC에서 받아 파일로 배포했다(`easy-20261214`).

막힌 이유: 운영 계정(`nveoloen`)은 `sudo -u inzent`로 `/srv/inzent/bin/deploy.sh`·`ops.sh`만 실행할 수 있다. `ops.sh`에 갱신 명령이 없고, 이 두 스크립트는 저장소 밖(서버에만)에 있어 root가 고쳐야 한다.

root 권한으로 할 일:

1. `/srv/inzent/bin/ops.sh`에 명령 추가. `audit:verify)` 블록을 복사해 이름만 바꾼다(같은 `-f`·`--env-file` 조합).

   ```sh
     public:refresh)   # 병원·약국·e약은요 data.go.kr 갱신(0068)
       docker compose <audit:verify 와 같은 -f·--env-file> --profile cron run --rm public-refresh
       ;;
   ```

   사용법 안내에도 `public:refresh  공공데이터(병원·약국·e약은요) 주간 갱신` 한 줄을 넣는다.
2. 한 번 손으로 돌려 확인: `sudo -u inzent /srv/inzent/bin/ops.sh public:refresh` → 출력 JSON의 `facility`·`drug_info`가 `refreshed`.
3. 크론 등록(`sudo crontab -u inzent -e`), `audit-verify`(04:00)와 시각을 나눈다:

   ```
   0 5 * * 0  /srv/inzent/bin/ops.sh public:refresh >> /srv/inzent/logs/public-refresh.log 2>&1
   ```

끝나면 이 절을 지운다.

## 서버 준비(sudo, 사람이 한다)

1. 공공데이터포털에서 병원정보서비스·약국정보서비스·의약품개요정보(e약은요) 활용 신청이 승인된 일반 인증키(Decoding 값)를 준비한다.
2. 키를 비밀 파일로 넣는다: 서버 비밀 폴더(`BZ_SECRETS_DIR`)에 `data_go_kr_key` 파일을 다른 비밀 파일과 같은 소유자·권한(읽기 전용)으로 만든다. 셸 기록에 남지 않게 편집기로 넣는다. 이 파일은 `public-refresh` 서비스에만 붙는다. 다음 배포 전에 넣어 두는 것을 권한다(compose 가 붙지 않은 비밀 파일이 없을 때 그냥 넘어가는지는 아직 서버에서 확인하지 않았다).
3. `inzent` 계정의 crontab에 등록한다(`sudo crontab -u inzent -e`). 경로는 서버의 compose 파일·환경 파일 위치에 맞춘다.

   ```sh
   # 일요일 05:00(한국 시각 기준 서버면). 실패하면 cron 메일·로그로
   0 5 * * 0  docker compose -f <compose.yml> --env-file <.env> --profile cron run --rm public-refresh >> <로그 파일> 2>&1
   ```

4. 처음 한 번은 손으로 돌려 결과를 본다: 위 명령을 `sudo -u inzent`로 실행하고 출력 JSON의 `facility`·`drug_info`가 `refreshed`인지 확인한다.

`public-refresh`는 `audit-verify`와 같은 `bz_jobs` 고정 주소(172.31.250.21)를 쓴다. 같은 시각에 돌면 주소 충돌로 하나가 실패하니 시각을 나눈다. 자주 도는 cron(팩스 결과 확인 등)이 생기면 주소를 따로 주고 `pg_hba`에 그 주소를 더한다.

## 확인

- 검색 화면의 "자료 기준" 날짜가 갱신일(`YYYY.MM.DD`)로 바뀐다.
- 실패 원인: `select dataset, source, refresh_attempted_at, refresh_error from ref.public_file_import;`
