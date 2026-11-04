# Lightsail 배포 구성 · 패스키 PRF PoC 도메인 · KMS 로컬 · 위탁 법규 조사 (2026-11-04)

확인일: 전 항목 2026-11-04. 도구: WebSearch/WebFetch만(브라우저 미사용). 표기: "확인 불가"=1차 자료로 못 찾음, "[추정]"=근거 없는 판단. 금액은 USD, 리전별 상이 가능.
기존 보고서 `info/2026-11-04_expo-webview-hybrid.md` 와 중복 없음(웹뷰 PRF는 그쪽 참조). 법률 항목은 **법률 검토 필요**(자문 아님).

## 1. 목적
도메인 없이 로컬 개발 → 컨테이너화 → Lightsail 컨테이너 배포 → (나중) EC2, RDS 보류·Postgres 동일 서버 운영 후 분리 계획의 실현성 검증. PoC 최소 도메인 조건, KMS 로컬 대체, 팩스 위탁 법규 요약.

## 2. 핵심 발견

### 2-1. Lightsail 컨테이너 서비스 사양·제약
| 항목 | 내용 | 출처 |
|---|---|---|
| 플랜(월) | Nano $7 (0.25 vCPU 공유/512MB), Micro $10 (0.25/1GB), Small $15 (0.5/1GB), Medium $40 (1/2GB), Large $80 (2/4GB), XLarge $160 (4/8GB). 서비스당 전송 500GB 포함. 가격 = 플랜 × 노드 수(scale, 최대 20). 비활성(disabled)이어도 과금, 삭제해야 중단 | [pricing](https://aws.amazon.com/lightsail/pricing/), [docs](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-container-services.html) |
| 한 서비스 내 구성 | 활성 배포 1개, 배포당 컨테이너 항목 최대 10개. **공개 엔드포인트 컨테이너는 1개만**(나머지는 내부). 같은 서비스 내 컨테이너끼리는 `localhost` 환경변수로 통신. 다른 서비스는 `<이름>.service.local:<포트>` | [deployments](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-container-services-deployments.html) |
| scale>1 | 워크로드가 노드마다 **복제**되고 로드밸런싱됨(= 상태 가진 컨테이너·단일 인스턴스 가정 암호 워커 부적합) | docs |
| 영속 스토리지 | 배포 항목 파라미터가 이름·이미지·실행명령·환경변수·포트뿐이며 **볼륨/마운트 항목 없음**(공식 문서 관찰). 제3자 자료도 "영속 스토리지 없음, S3·관리형 DB 사용"으로 서술. 공식 문서에 "재배포 시 데이터 소실" 명시 문구는 확인 불가 | [deployments](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-container-services-deployments.html), [timdietrich](https://timdietrich.me/blog/lightsail-containers/), [ServerFault 미러](https://kiwix.lema.org/serverfault.com_en_all_2023-11/questions/1094114/can-i-mount-a-lightsail-disk-as-a-volume-on-a-container-service) |
| 도메인·HTTPS | 기본 도메인 `*.cs.amazonlightsail.com` 자동 HTTPS. 커스텀 도메인 최대 4개, 도메인 검증형 Lightsail 인증서(CNAME 검증), HTTP→HTTPS 자동 리다이렉트. 공개 엔드포인트는 **HTTPS만**(TCP/UDP 불가). Lightsail DNS 존 이용 시 apex 연결 가능(존 요금 없음), 외부 DNS는 ALIAS 지원 필요 | [domains](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-enabling-container-services-custom-domains.html), [FAQ](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-containers.html) |
| 환경변수/시크릿 | 환경변수만 제공. **별도 시크릿 저장소 기능은 문서에 없음**(확인 불가) → 값이 배포 설정에 평문 저장 [추정] | deployments |
| 로그·모니터링 | stdout/stderr만, **최근 3일** 보관. CPU·메모리 지표만, **경보 미지원** | [logs](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-viewing-container-service-container-logs.html), FAQ |
| 이미지 | 비공개 레지스트리 미지원(공개 레지스트리 또는 로컬에서 Lightsail로 push) | FAQ |
| 백업 | 컨테이너 서비스 자체 백업/스냅샷 기능은 문서에 없음(확인 불가) | - |
| AWS IAM 접근 | 컨테이너에 IAM 역할을 붙이는 방법은 **확인 불가**. re:Post 사례는 전용 IAM 사용자 액세스 키를 앱에 넣는 방식 | [re:Post](https://repost.aws/questions/QUP_Hp7MnDTmm-plI572OkVA/lightsail-and-kms) |

**Postgres를 같은 컨테이너 서비스에서 운영하는 판단: 비권장(데이터 유실 위험 높음).** 근거: 볼륨 항목 부재, 노드 교체·재배포·삭제 시 컨테이너 파일시스템 소실 가능, scale>1 시 DB 복제본이 독립 생성됨, 백업 수단 없음. 내부 도메인 노출 문제도 re:Post 답변에서 지적. 개발/스테이징 폐기용으로만 허용. 주민번호 등 암호문을 담는 운영 DB에는 부적합.

### 2-2. Lightsail 관리형 DB 사양
| 항목 | 내용 | 출처 |
|---|---|---|
| 플랜(Standard/HA, 월) | 1GB/1코어/40GB $15 (HA $30), 2GB/1코어/80GB $30 ($60), 4GB/2코어/120GB $60 ($120), 8GB $115 ($230) 등 | [pricing](https://aws.amazon.com/lightsail/pricing/) |
| **암호화** | 가격표 기준 **$15 플랜만 "Encryption: No"**, $30 이상 Yes. 반면 FAQ는 "저장·전송 암호화"를 일반 서술 → 문서 간 불일치. 주민번호 취급이면 $30 이상 선택 + 콘솔 확인 권장 | pricing, [FAQ](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-databases.html) |
| 백업·PITR | 자동 백업 무료, **최근 7일 PITR(5분 단위)**, 새 DB로 복원. DB 삭제 시 자동 백업도 삭제. 수동 스냅샷 $0.05/GB-월(7일 초과·삭제 후 보존용). 스케일 다운 불가(스냅샷→더 큰 DB로만 확장) | FAQ, [PITR doc](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-creating-a-database-from-point-in-time-backup.html) |
| 버전 | 문서상 PostgreSQL **12~16**(12는 2025-02 신규 생성 종료). **PostgreSQL 17 제공 여부는 확인 불가**(미발견). SPECS는 PG17 확정(D-009) → 버전 불일치 위험 | [choosing a DB](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-choosing-a-database.html) |
| 접속 | 기본 private 모드(Lightsail 인스턴스만 접근), public 모드로 전환 가능(장기 비권장). 컨테이너 서비스에서 접근하는 공식 절차: 문서는 **DB의 공개 엔드포인트 호스트명을 환경변수에 넣는 예**를 제시. VPC 피어링 방식은 re:Post 비공식 답변만 확인 → 컨테이너→private DB 경로는 **확인 불가**. 포트는 사용자가 관리 불가, IP 허용 목록 기능은 확인 불가 | [deployments](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-container-services-deployments.html), [re:Post](https://www.repost.aws/ko/questions/QUz4umdQk5QuqWoXR25Cf1FA/how-do-i-enable-an-app-in-a-lightsail-container-service-to-connect-to-an-rds-instance) |
| EC2 연결 | 공용 인터넷 경유만, VPC 피어링 불가(DB↔EC2). 전송량 한도 소모 | FAQ |
| 확장/리전 | 인스턴스·DB는 같은 리전만, 다른 AZ는 가능 | FAQ |

### 2-3. 대안 비교
| 옵션 | 월 최저비용(실사용 현실치) | 운영 부담 | 데이터 안전 | PITR | 비고 |
|---|---|---|---|---|---|
| (a) Lightsail Managed DB만 | $15 (암호화 No) / **$30 (2GB, 암호화 Yes)** | 낮음(패치·백업 자동) | 높음(7일 PITR, 단일 AZ) | 7일 | 앱 컴퓨트는 별도 필요 |
| (b) Lightsail 인스턴스 1대에 compose(앱+PG) | $12 (2GB) ~ $24 (4GB). 스냅샷 $0.05/GB-월 추가 | 높음(PG 백업·복구·패치 직접) | 중~낮음(PITR은 WAL 아카이빙 직접 구성 필요 [추정]. 자동 스냅샷만으로는 시점 일관성 주의 [추정]) | 직접 구성 | 인스턴스 디스크는 영속. 3프로세스+PG를 2GB에 올리면 빠듯 [추정] → 4GB 권장 |
| (c) 컨테이너 + Managed DB | Micro $10~Small $15(=컨테이너) + DB $30 = **$40~45** (스케일 1) | 낮음 | 높음 | 7일 | crypto-worker를 단일 노드로 유지해야 함. 3프로세스를 한 서비스 내 컨테이너로 두면 노드당 한 번에 복제 → scale=1 고정 |
| (d) 외부 저가 Postgres(참고) | Neon 무료/유료 약 $19~ (PITR 내장, 무료는 짧음), Supabase Pro $25 (PITR 부가 약 $100/월) | 낮음 | 높음 | Neon 포함 / Supabase 유료 부가 | 2차 출처, 가격 변동. 한국 리전·개인정보 국외이전 문제 [법률 검토 필요] |
참고 출처: [Neon FAQ](https://neon.com/faqs/managed-postgres-providers-point-in-time-recovery), [Supabase 요금 정리(2차)](https://schematichq.com/blog/supabase-pricing).
- RDS(참고, 보류): 이번에 가격 미조사. 기존 stack-proposal은 db.t4g.micro~small [추정].

**DB 분리 이전 절차와 다운타임 [추정, 공식 절차 미확인]**
1. 같은 서버 PG → 별도 DB: `pg_dump | pg_restore` 방식은 쓰기 중단 필요, 다운타임 ≈ 덤프·복원 시간(데이터 수 GB 이하면 분 단위~수십 분). 
2. 논리 복제(logical replication)로 거의 무중단 전환 가능하나 대상이 Lightsail Managed DB일 때 복제 권한 허용 여부는 **확인 불가**. RDS는 지원 [추정].
3. Lightsail DB에는 "데이터 import 모드"(자동 백업·로그 일시 중지) 존재 → 이전 중 PITR 공백 발생([FAQ](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-databases.html)).
4. 권장: DB 접속 문자열을 환경변수로만 참조, 마이그레이션 SQL·RLS GRANT를 리포에 보관(`packages/db`), 이전 리허설을 스테이징에서 수행.

### 2-4. 이 프로젝트 배치 권장안 (api / crypto-worker / jobs + PG + pg-boss)
제약: crypto-worker는 **해제 세션을 프로세스 메모리에 보관**(단일 인스턴스), api는 평문 미취급, 3프로세스는 DB 역할 분리(bz_app/bz_crypto/bz_jobs).
| 단계 | 구성 | 월비용(추정) | 비고 |
|---|---|---|---|
| 개발 | 로컬 docker compose: PG17, MinIO, 3프로세스 | $0 | PG 버전은 클라우드 DB 지원 버전과 맞출 것(PG16 권장 검토) |
| **스테이징/초기 운영 권장 1순위** | (b) Lightsail 인스턴스 4GB($24)에 compose: caddy(자동 TLS)+api+crypto+jobs+PG(볼륨 영속) + 별도 디스크/스냅샷 + 외부 덤프(S3) | ~$24~30 | compose가 로컬과 동일, 볼륨·`ulimit -c 0`·tmpfs·읽기전용 FS 등 crypto 하드닝 가능. 대신 PG 백업 직접 운영 |
| 대안 | (c) 컨테이너(Small $15, scale=1) + Managed DB $30 | ~$45 | 백업·PITR 안전, 단 DB 연결 경로(공개 엔드포인트) 확인 불가 항목 해소 필요. 컨테이너 서비스는 메모리 tmpfs·ulimit·읽기전용 루트 설정 가능 여부 확인 불가 |
| 후속 | EC2 + RDS 또는 EC2+분리 DB | - | 기존 stack-proposal §7 |
- 최소 사양 [추정]: api 256~512MB, crypto-worker 512MB(PDF 렌더·sharp·tmpfs 포함 시 1GB), jobs 256MB, PG 512MB~1GB(shared_buffers 포함). 합계 약 2~3GB → **인스턴스 4GB 또는 컨테이너 Small(1GB)×3은 부족**; 한 컨테이너 서비스에 3컨테이너를 넣으면 한 노드 자원을 공유하므로 Medium($40, 2GB) 이상 필요 [추정]. 이 경우 (c) 총액 $70 안팎.
- 비용 요약(추정): 인스턴스 안 ≈ $24~30, 컨테이너+Managed DB 안 ≈ $55~70(크기에 따라). 인스턴스 안이 저렴하나 운영 부담 큼.
- Vercel 프론트: 도메인 연결 시 app/admin 각각 서브도메인. 기존 가정과 충돌 없음.

### 2-5. 패스키 PRF PoC 도메인 조건
| 질문 | 결과 | 출처 |
|---|---|---|
| localhost에서 WebAuthn | 가능. `localhost`는 보안 컨텍스트이며 RP ID로 사용 가능(Chromium 문서). LAN IP+HTTP는 보안 컨텍스트가 아니라 WebAuthn 비노출 | [Chromium origins](https://chromium.googlesource.com/chromium/src/+/main/content/browser/webauth/origins.md), [Corbado](https://www.corbado.com/blog/test-passkeys-localhost-ngrok.md) |
| localhost에서 **PRF** 동작 | PRF 확장이 localhost 오리진에서 제한되는지 **확인 불가**(제한 근거도 확인 못함). PRF는 인증기·OS·패스키 관리자 의존이며 Chrome 가상 인증기 지원 여부도 stack-proposal에서 확인필요 상태 | - |
| 실기기 테스트 | 휴대폰은 PC의 localhost에 접근 불가 → **HTTPS 공개 URL 필요**. 터널(ngrok/cloudflared)로 가능 | Corbado |
| RP ID 고정 문제 | RP ID는 오리진의 유효 도메인(또는 등록가능 도메인 접미사)이어야 함 → 터널 도메인이 RP ID가 됨. 패스키는 RP ID에 묶여 **다른 RP ID에서 재사용 불가**. PRF 출력도 credential·RP ID 의존 → 터널 도메인에서 만든 래핑 키는 운영 도메인에서 무효(기존 stack-proposal §7과 일치) | Corbado, [WebAuthn issue](https://github.com/w3c/webauthn/issues/1766) |
| 터널 종류 | cloudflared quick tunnel(`trycloudflare.com`)은 **프로세스마다 랜덤 호스트명**, SLA 없음, SSE 미지원. 고정 호스트는 named tunnel(Cloudflare에 내 도메인 필요). ngrok 무료는 `ngrok-free.app` 고정 도메인 1개(Corbado 기재, 현행 정책은 확인 불가). 자체 도메인 연결은 유료 | [Cloudflare quick tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/), Corbado |
| iOS 앱/웹뷰(webcredentials) | 앱은 RP ID 도메인과 `webcredentials:<domain>` associated domains + 도메인의 `/.well-known/apple-app-site-association` 필요. 개발 빌드에서 `?mode=developer`로 Apple CDN 우회 가능(개발 서명 빌드 한정, 포럼·블로그 수준 출처). **터널 랜덤 도메인은 매번 AASA/entitlement 재설정이 필요**하여 사실상 부적합 | [Apple forum](https://developer.apple.com/forums/thread/838975), [digitalbunker](https://digitalbunker.dev/apple-app-site-association/), [Apple Supporting passkeys](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys) |
| Android 앱/웹뷰 | `/.well-known/assetlinks.json`(`delegate_permission/common.get_login_creds`), `application/json`, HTTPS, 잘못된 JSON은 조용히 실패. 서명 키 SHA-256 필요 | [Android Credential Manager](https://developer.android.com/identity/sign-in/credential-manager), [codelab](https://codelabs.developers.google.com/seamless-credential-sharing) |
| 도메인 구매 필요성 | **웹(브라우저) PRF 매트릭스 PoC는 터널(ngrok 무료 고정 도메인)로도 가능**. **웹뷰/네이티브 앱 PoC와 장기 개발은 고정 도메인 사실상 필요**(AASA·assetlinks를 임의 도메인에 호스팅해야 하고, RP ID를 한 번 정하면 변경 불가). `.com` 연 약 $10~11(Cloudflare Registrar 2차 자료, Verisign 도매가 2026-11-01 인상 보도로 현행가 확인 불가) | [costgoat](https://costgoat.com/compare/domains/com), [startupowl](https://startupowl.com/reviews/cloudflare-registrar) |
- 권장: PoC 환경 전용 도메인(예: poc 서브도메인)과 운영 RP ID를 **분리**해 정할 것. 단 운영 RP ID 후보 도메인이 이미 정해졌다면 그 도메인 하나를 지금 구매해 PoC부터 동일 RP ID 사용이 안전(운영 이전에 테스트 사용자 키를 폐기). 이 결정은 N12 사항으로 Master에게 반환.

### 2-6. AWS KMS 접근
| 환경 | 방법 | 출처 |
|---|---|---|
| Lightsail 인스턴스/컨테이너 | EC2식 인스턴스 프로파일은 가격·문서 페이지에서 언급 없음(확인 불가). 알려진 방식은 전용 IAM 사용자 + 액세스 키(최소 권한: `kms:GenerateMac`만) 환경변수/파일 주입. 장기 키 유출 위험 → crypto-worker에만 주입, 키 정책에서 호출자 제한, CloudTrail 모니터링 | [re:Post](https://repost.aws/questions/QUP_Hp7MnDTmm-plI572OkVA/lightsail-and-kms) |
| 로컬 | LocalStack 공식 문서: KMS의 **GenerateMac/VerifyMac "Implemented"**, HMAC 키 생성 지원. 단 암호문 포맷이 AWS와 달라 환경 간 복호화 호환 불가(HMAC 값 AWS와 동일한지는 확인 불가). **2026-03-23 커뮤니티 에디션 종료**, 단일 이미지는 **계정+auth token 필요**, 무료 티어는 비상업 용도만(상업 개발은 유료) | [LocalStack KMS](https://docs.localstack.cloud/aws/services/kms/), [LocalStack 블로그](https://blog.localstack.cloud/2026-upcoming-pricing-changes/) |
| 대안(참고) | 목 `KeyProvider`(기존 계획), MiniStack 등 신규 에뮬레이터는 GenerateMac 보도가 있으나 검증 부족 | [MiniStack](https://www.ministack.org/blog/changelog-v1-4-15) |
- 함의: 로컬은 자체 목 HMAC 구현(Node `crypto` HMAC)을 기본으로 두고, LocalStack은 선택(상업 라이선스 확인 필요). 통합 테스트는 실제 KMS 스테이징 키로.

### 2-7. 외부 개인 위탁 발송과 개인정보보호법 제26조 (요약, **법률 검토 필요**)
공식 법령 원문(국가법령정보센터)은 이번 조사에서 로드 실패 → 아래는 해설·기사 수준, 항 번호는 출처마다 상이(개정 전후). 원문 대조 필수.
- 문서화: 위탁 시 문서로 ① 위탁업무 목적·범위 ② 목적 외 처리 금지 ③ 재위탁 제한 ④ 기술적·관리적 안전조치 ⑤ 접근 제한 ⑥ 관리·감독 ⑦ 손해배상 등(법 26조 1항, 시행령 8조 1항) ([해설 모음(2차)](https://www.nepla.ai/wiki/it-%EC%A0%95%EB%B3%B4-%EB%B0%A9%EC%86%A1%ED%86%B5%EC%8B%A0/%EA%B0%9C%EC%9D%B8%EC%A0%95%EB%B3%B4-%EC%9C%84%EC%B9%98%EC%A0%95%EB%B3%B4-%EC%8B%A0%EC%9A%A9%EC%A0%95%EB%B3%B4/%EA%B0%9C%EC%9D%B8%EC%A0%95%EB%B3%B4-%EC%B2%98%EB%A6%AC%EC%9C%84%ED%83%81%EC%8B%9C-%EB%B2%95%EC%A0%81-%EC%9D%98%EB%AC%B4-zr592qrv96k4), [보안뉴스](https://m.boannews.com/html/detail.html?idx=71385))
- 공개: 위탁 업무 내용과 수탁자를 정보주체가 쉽게 확인하도록 공개(처리방침 등).
- 교육·감독: 수탁자 교육, 처리 현황 점검. 재위탁 시 최초 위탁자 동의(2023-03 개정).
- 책임: 수탁자의 손해는 위탁자 소속 직원으로 간주(손해배상), 수탁자도 안전성 확보조치 의무. 위반 시 과태료 사례 있음.
- 안전조치(법 29조, 시행령 30조): 내부관리계획, 접근권한 관리, 접근통제, **암호화(비밀번호 일방향·고유식별정보 암호화 저장·전송구간 암호화)**, 접속기록 보관·점검, 악성프로그램 대응, 물리적 조치. 접속기록 보관 기간은 이번 조사에서 확인 불가([시행령 30조 정리](https://itwiki.kr/w/개인정보 보호법 시행령 제30조)).
- 이 프로젝트 쟁점 [법률 검토 필요]: "외부 개인에게 위탁 발송" 시 그 개인이 개인정보 수탁자인지/제3자인지, 주민번호 포함 PDF를 개인이 수령하는 경우의 고유식별정보 처리근거(법 24조의2), 설계사(위탁자)와 플랫폼 운영자의 위·수탁 관계 및 팩스 벤더·클라우드의 재위탁 동의 구조. 위·수탁 계약서 템플릿 필요.

## 3. 출처
본문 인라인 링크 참조(확인일 모두 2026-11-04).

## 4. 막힌 점 / 확인 불가
- 컨테이너 서비스의 볼륨 항목 부재는 "파라미터 목록상 관찰"이며, 소실 조건을 명시한 공식 문장은 확인 불가.
- 컨테이너 서비스 IAM 역할/시크릿 저장소/ulimit·tmpfs·읽기전용 FS 설정 가능 여부, 컨테이너→private Managed DB 공식 연결 절차, DB IP 허용 목록: 확인 불가.
- Lightsail Managed DB의 PostgreSQL 17 제공, 논리 복제 허용, 1GB 플랜 암호화 여부(문서 간 불일치): 확인 불가.
- localhost에서 PRF 동작, WKWebView/Android WebView PRF(기존 보고서 이월): 확인 불가.
- ngrok 무료 고정 도메인 현행 정책, RDS 현행 가격, 법령 원문 및 접속기록 보관 기간: 확인 불가.
- blockers.md 갱신 없음(로그인·결제 장벽 없음; 브라우저 미사용).

## 5. 권장 다음 조사
1. Lightsail 계정 콘솔에서 PG 제공 버전·$15 플랜 암호화·컨테이너→DB 연결 직접 확인(사람 로그인 필요, 요청 시 진행).
2. 운영 RP ID 도메인 확정(N12) 후 AASA/assetlinks 호스팅 PoC. 
3. PRF 매트릭스 실기기 PoC(브라우저/앱/웹뷰 3종 분리).
4. RDS vs Lightsail DB 현행 가격·PITR 비교, 국가법령정보센터 원문 확인, 법률 자문.
