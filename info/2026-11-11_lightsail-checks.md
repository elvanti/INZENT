# TASK-091 Lightsail 확인 사항 (2026-11-11)

확인일 전 항목 2026-11-11. 도구: WebSearch/WebFetch (브라우저·로그인 미사용). 표기: [확인]=공식 문서에서 직접 확인, [추정]=근거 없는 판단, 불명=1차 자료로 못 찾음.
2026-11-04 보고서(`info/2026-11-04_deploy-lightsail-and-poc.md`)에서 이미 확인된 것(컨테이너 플랜·가격, 도메인 4개 제한, 관리형 DB 가격·PITR, 로그 3일 등)은 반복하지 않고 아래 신규/재확인 항목만 적는다.

## 1. 항목별 결론

| 항목 | 결론 | 근거 |
|---|---|---|
| 컨테이너 서비스 영속 스토리지 | **불가(조건부 확정)**. 컨테이너 항목 파라미터는 이름·이미지·실행명령·환경변수·포트뿐. 볼륨/마운트/ulimit/tmpfs/읽기전용 루트/시크릿/IAM 역할 항목은 문서 어디에도 없음. "재배포 시 데이터 소실" 명시 문장은 여전히 없음 | [deployments](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-container-services-deployments.html), [FAQ](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-containers.html) |
| 컨테이너 서비스에 PG 포함 | **불가 판정 유지**. 볼륨 없음 + 배포 수정 시 컨테이너 재생성 + 서비스 삭제 시 컨테이너 노드 영구 삭제(FAQ) | 위 + FAQ "stopping vs deleting" |
| 대안 A: 인스턴스 + docker compose | **가능**. 인스턴스 SSD 영속, Docker 직접 설치(root). 4GB $24/월(2vCPU, 80GB SSD, 4TB 전송), 2GB $12, 8GB $44. 정적 IP 포함. 추가 블록 스토리지 $0.10/GB-월(8GB부터) | [pricing](https://aws.amazon.com/lightsail/pricing/) |
| 대안 B: 앱=컨테이너 서비스 + 관리형 DB | 가능하나 컨테이너→DB 연결이 DB **공개 엔드포인트** 호스트명(환경변수) 방식으로만 문서화됨. private 경로 불명 | deployments "Communication" 절 |
| 대안 C: 관리형 DB 단독 | 문서상 PostgreSQL **12~16만** 나열, **17 없음**(재확인, D-009 PG17과 충돌) | [choosing a DB](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-choosing-a-database.html) |
| 하드닝(tmpfs/ulimit/읽기전용/스왑) | **컨테이너 서비스: 설정 수단 문서에 없음(불가로 간주)**. **인스턴스: 가능** — 일반 Linux VM이므로 `compose.yml`의 `tmpfs`·`ulimits`(core 0)·`read_only`·`mem_limit`, 호스트 `sysctl`/스왑 파일 설정 모두 직접 제어 [추정: 표준 Docker 기능이며 Lightsail 문서에 제한 언급 없음]. 스왑 기본값은 이미지별로 상이(불명, 새 인스턴스에서 `swapon --show` 확인 필요). 메모리 해제 세션 보관 워커는 스왑으로 평문 페이지가 디스크에 쓰일 수 있음 → 스왑 비활성 또는 암호화 스왑 검토 [추정] | 방화벽 문서 및 일반 Docker 문서 |
| IAM/KMS 자격 증명 | **EC2식 인스턴스 프로파일/서비스 역할은 Lightsail 미지원**: 공식 IAM 문서가 "service roles 미지원", 리소스 기반 정책·ACL 미지원, 서비스 연결 역할은 Lightsail 자체용. 컨테이너/인스턴스에 역할 부착 방법 문서 없음. 대안: ① 최소 권한 IAM 사용자 액세스 키(crypto-worker 전용, `kms:GenerateMac`·`Decrypt` 등만, 정기 회전, CloudTrail 감시) ② **IAM Roles Anywhere**(AWS 외부 워크로드용 X.509 인증서로 임시 자격 발급, 자체 CA를 trust anchor로 등록) — Lightsail 인스턴스에 적용 가능 여부는 문서에 명시 없음, 서버 입장에서는 "AWS 외부 호스트"로 동작할 것으로 [추정]. 인증서·CA 운영 부담 큼, 소규모엔 ①이 현실적 [추정]. Roles Anywhere 요금은 미확인 | [Lightsail IAM](https://docs.aws.amazon.com/lightsail/latest/userguide/security_iam_service-with-iam.html), [Roles Anywhere](https://docs.aws.amazon.com/rolesanywhere/latest/userguide/introduction.html), [re:Post](https://repost.aws/questions/QUP_Hp7MnDTmm-plI572OkVA/lightsail-and-kms) |
| 도메인/TLS(컨테이너 서비스) | 기본 도메인 HTTPS 자동, 커스텀 도메인은 도메인 검증 인증서, HTTP→HTTPS 자동 리다이렉트, 공개 엔드포인트는 HTTPS만(2026-11-04 확인분 재확인) | [FAQ](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-containers.html) |
| 도메인/TLS(인스턴스) | 정적 IP에 A/AAAA 레코드. Lightsail DNS 존(최대 6개, TTL 60초 고정)에서 관리 가능, 외부 DNS도 가능. TLS는 **직접**(caddy 자동 인증서 [추정], 80/443 방화벽 개방 필요: 기본 규칙은 SSH 22·HTTP 80만이므로 443 수동 추가). 방화벽은 **허용 규칙만**·인바운드만 제어(아웃바운드 전체 허용), IPv4/IPv6 별도, 소스 IP 제한 가능(SSH를 관리자 IP로 제한 권장). Lightsail은 정적 IPv6 미지원 | [DNS](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-dns-in-amazon-lightsail.html), [firewall](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-firewall-and-port-mappings-in-amazon-lightsail.html) |
| 인스턴스 사설망 | 방화벽 규칙은 공개 IP 경유 트래픽에만 적용, 같은 리전 Lightsail 리소스는 사설 IP로 도달 가능(방화벽 우회) → 다른 인스턴스 추가 시 주의 | firewall 문서 |

## 2. 월 비용 추정 (소규모, USD, 리전별 상이 가능)

| 구성 | 내역 | 월 합계 |
|---|---|---|
| **A. 인스턴스 4GB + compose(PG 동거)** | $24 + 일일 자동 스냅샷(80GB 기준 최대 약 $4, 증분이라 실제는 더 낮을 수 있음 [추정]) + 외부 덤프용 S3/객체 스토리지($1~) + KMS 키·호출료(미조사) | 약 $29~35 |
| A'. 인스턴스 2GB | $12 + 스냅샷 약 $3 + 객체 $1. 3프로세스+PG는 빠듯 [추정] | 약 $16~20 (비권장) |
| A''. 인스턴스 8GB | $44 + 스냅샷 약 $8 | 약 $50~55 |
| B/C. 컨테이너 Small $15 + 관리형 DB 2GB $30 | 컨테이너 1노드는 메모리 1GB 한계 → 3프로세스 적재 곤란, Medium $40이면 총 $70+ | $45~75 |

가격 출처: [pricing](https://aws.amazon.com/lightsail/pricing/) (인스턴스 번들, 블록 스토리지 $0.10/GB, 스냅샷 $0.05/GB, 컨테이너 노드). IPv6 전용 번들(4GB $20)은 존재하나 공개 IPv4 불가로 api. 서버에 부적합 [추정].

## 3. 같은 서버 PostgreSQL 백업 방법

1. **Lightsail 자동 스냅샷**: 인스턴스/디스크 일일 자동, 최근 7개 보관, 원본 삭제 시 자동 스냅샷도 삭제(수동 스냅샷은 유지), 복원은 같거나 더 큰 플랜으로만. [snapshots](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-snapshots-in-amazon-lightsail.html). 스냅샷의 DB 시점 일관성(앱 정합성 보장 여부)은 문서에 명시 없음 → **크래시 일관성 수준 [추정]**, 단독 신뢰 금지.
2. **논리 덤프**(`pg_dump`, 암호화 후 S3/객체 스토리지로 전송): 단순·이식성 높음(향후 RDS/버전 변경 이전에도 사용). RPO=덤프 주기. 단 PITR 불가.
3. **연속 아카이빙 + PITR**: `wal_level=replica`, `archive_mode=on`, `archive_command`로 WAL을 외부(S3 등)에 보관 + 주기적 `pg_basebackup`. 복구는 base backup + `restore_command` + `recovery_target_time`. `archive_timeout`으로 유실 상한 제어. 설정 파일(`postgresql.conf`/`pg_hba.conf`)은 별도 백업 필요, `pg_dump`는 이 방식에 쓸 수 없음. [PostgreSQL 17 문서](https://www.postgresql.org/docs/17/continuous-archiving.html). (pgBackRest·WAL-G 같은 도구는 이번에 미조사.)
4. 권장 조합 [추정]: ③ WAL 아카이빙+베이스백업 + ② 일일 논리 덤프 + ① 스냅샷(전체 장애 대비), 백업 암호화 키는 KMS 대칭 키(stack-proposal §7-3). 복구 훈련은 TASK-092 범위.

## 4. stack-proposal §7-2 / §7-1 '[확인 대기]' 항목별 판정

| 쟁점(§7-2) | 판정 | 요지 |
|---|---|---|
| 컨테이너 서비스 영속 스토리지 유무 | **확인됨(없음)** | 볼륨 파라미터 부재. PG 포함 불가 → 인스턴스 + compose 분기 채택 |
| tmpfs·ulimit·스왑·읽기전용 FS | **확인됨(컨테이너 서비스 불가 / 인스턴스 가능)** | 컨테이너 서비스는 설정 항목 없음. 인스턴스는 표준 Docker·Linux 설정(단, 인스턴스 쪽 가능성은 [추정] 수준: Lightsail이 막는다는 문서 없음) |
| IAM 역할 연동 | **부정됨(역할 부착 미지원)** | 서비스 역할 미지원. 액세스 키 또는 Roles Anywhere(Lightsail 적용성 불명) |
| 객체 저장소 | **확인됨** | Lightsail 객체 스토리지 $1(5GB)·$3(100GB)·$5(250GB) 번들, S3도 가능. `ObjectStore` 포트 뒤에 두는 설계 유효. KMS는 어차피 AWS 계정 IAM 키가 필요하므로 S3 사용이 자격 증명 면에서 단순 [추정] |
| 커스텀 도메인·TLS | **확인됨** | 컨테이너 서비스: 기본 기능. 인스턴스: 직접(caddy) + 방화벽 443 개방 |
| 비용 | **확인됨(추정 포함)** | §2 표. 1순위 A는 약 $29~35 |
| §7-3 시크릿: 플랫폼 시크릿 또는 SSM | **여전히 불명→사실상 부정** | 컨테이너 서비스에 시크릿 저장소 문서 없음(환경변수만). 인스턴스에서는 파일/환경 주입. SSM 접근도 IAM 자격 필요(위 IAM 항목과 동일 제약) |
| §6 DB4 영속 볼륨 제공 여부 | **확인됨(컨테이너 서비스 없음 / 인스턴스 SSD·블록 스토리지 있음)** | |
| 관리형 DB PG17 | **부정됨(미제공)** | 문서상 12~16 |
| 컨테이너 수 제한 | **확인됨** | 배포당 10개, 공개 엔드포인트 1개(2026-11-04), 서비스 scale>1이면 복제 |

## 5. architect가 stack-proposal에 반영할 변경점 (제안)

1. §7-2 [확인 대기] 해제: S2 기본안 = **Lightsail 인스턴스(4GB) + docker compose(caddy+api+crypto+jobs+PG)**. 컨테이너 서비스 PG는 폐기, 관리형 DB는 PG16 이하 제약(D-009와 충돌)으로 후속 옵션.
2. §7-3 시크릿: 컨테이너 서비스 시크릿 없음. 인스턴스에서 파일 시크릿(권한 600, compose secrets) 주입, SSM은 IAM 키 문제로 보류.
3. KMS 자격: 최소 권한 IAM 사용자 키를 crypto-worker에만 주입 + 회전 절차 + CloudTrail 알림 [N21 연관]. Roles Anywhere는 장기 옵션으로 병기(Lightsail 적용성 추가 확인 필요).
4. scope-draft §5-5 하드닝: `tmpfs`·`ulimits core:0`·`read_only`·스왑 비활성/암호화는 인스턴스 compose에서 처리. 호스트에서 `swapon --show`, `sysctl` 검증 항목을 TASK-093 done_when에 추가 제안.
5. §5-1/DB5: 백업 3중(WAL 아카이빙·덤프·스냅샷), 스냅샷은 크래시 일관성 가정, 오프호스트(S3) 복사 필수.
6. 도메인/TLS: 인스턴스는 정적 IP + A 레코드(api.), 방화벽 443 개방, SSH 소스 IP 제한. 정적 IPv6 없음 주의. RP ID 불변 원칙과 충돌 없음.
7. D-009 PG17 유지 시 관리형 DB 이전 경로 제한을 §5-1 DB7에 명기(이전 대상은 RDS 또는 PG16 다운그레이드 불가 → RDS/자체 호스팅).
8. 비용 표(§7-3): A 약 $29~35 / 컨테이너+관리형 DB $45~75.

## 6. 막힌 점·불명

- Lightsail 인스턴스에서 IAM Roles Anywhere 동작, 인스턴스 메타데이터로 임시 자격 수급 여부: 공식 문서 확인 못함(콘솔 확인 필요, 로그인은 사람이 해야 함).
- 컨테이너 서비스 스토리지 소실 조건의 명시 문장, 스냅샷의 DB 일관성 수준, 기본 이미지의 스왑 유무, KMS 요금, Roles Anywhere 요금, 관리형 DB 논리 복제 허용: 불명.
- `info/blockers.md` 갱신 없음(접근 장벽은 없었음, 불명 항목은 콘솔 접속이 필요한 것들).

## 7. 권장 다음 조사

1. 사람 로그인 하에 Lightsail 콘솔에서 인스턴스 메타데이터·스왑·Ubuntu 이미지 확인(PoC 인스턴스 1회).
2. KMS 요금과 HMAC 호출 비용, S3/객체 스토리지 선택 비교.
3. WAL-G/pgBackRest 도입 가능성과 복구 훈련 절차(TASK-092).
