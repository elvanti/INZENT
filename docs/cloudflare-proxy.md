# Cloudflare 프록시 전환 절차

2026-12-11 결정: Cloudflare 프록시(주황 구름)는 실제 서비스를 여는 날 한 번에 켠다. 그전에는 호스트 Caddy + API 레이트 리밋(IP·IP 대역·계정)만 쓴다.

지금 요청 흐름: 클라이언트 → 호스트 Caddy(TLS) → web(nginx) → api. 전환 뒤: 클라이언트 → Cloudflare → 호스트 Caddy → web → api.

## 0. 먼저 풀어야 할 것: 응답 시간 100초 제한

Cloudflare 프록시는 원 서버 응답을 100초까지만 기다리고 넘으면 524를 돌려준다(Free·Pro·Business. Enterprise만 늘릴 수 있다).
미청구 조회 CODEF 중계(`/v1/public/unclaimed/*`)는 고객 인증을 1차 요청과 2way 요청으로 이미 나눠 받지만, 한 번의 요청 안에서 CODEF가 보험다보여·심평원 자료를 모으는 동안 응답을 붙잡고 기다린다. 그 대기 한도가 300초다(CODEF 클라이언트 `timeoutMs`, nginx `proxy_read_timeout 310s`). 실제 수집이 100초를 넘는 일이 얼마나 되는지는 재 보지 않았다. 넘는 요청은 프록시를 켜면 524로 끊긴다(서버는 계속 돌아 CODEF 호출 횟수만 쓴다).

고객 화면은 기다리는 동안 "최대 5분, 새로고침하지 않아도 된다"고 안내한다(`front/web/src/features/unclaimed/components/CustomerSteps.tsx`). 아래 어느 쪽을 고르든 이 문구의 시간도 같이 맞춘다.

택1(전환 전에 정한다):

- 중계를 비동기로 바꾼다: 요청은 바로 접수 번호를 돌려주고, 브라우저가 결과를 짧게 나눠 묻는다.
- 이 경로만 프록시하지 않는 별도 호스트 이름(회색 구름)으로 보낸다. 그 이름은 Cloudflare 보호를 받지 못한다.

## 1. 호스트 Caddy (전환 전에 해 둬도 안전)

Caddy 설정은 저장소 밖(호스트)에 있어 sudo로 사람이 고친다.

```caddyfile
{
  servers {
    # Cloudflare 에서 온 연결일 때만 CF-Connecting-IP 를 믿는다. 그 밖의 연결은 상대 주소가 곧 클라이언트 IP 다
    trusted_proxies static 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
    client_ip_headers CF-Connecting-IP
  }
}

subpa.kr {
  reverse_proxy 127.0.0.1:<web 포트> {
    # nginx 는 XFF 가 [클라이언트] 한 개라고 가정한다(front/nginx/default.conf). trusted_proxies 를 두면 Caddy 가
    # 받은 XFF 에 Cloudflare IP 를 덧붙이므로, 복원한 클라이언트 IP 하나로 덮어쓴다
    header_up X-Forwarded-For {client_ip}
  }
}
```

- 대역은 2026-12-11에 https://www.cloudflare.com/ips-v4 , https://www.cloudflare.com/ips-v6 에서 받은 값이다. 전환 날 다시 받아 맞춘다.
- `header_up X-Forwarded-For {client_ip}`를 빠뜨리면 nginx가 Cloudflare IP를 클라이언트로 본다. 그러면 모든 사용자가 Cloudflare IP 몇 개로 보여 로그인 IP·대역 한도에 한꺼번에 막히고, 감사 기록의 IP가 틀린다.
- 직접 접속한 상대가 `CF-Connecting-IP`를 위조해도, 상대 주소가 Cloudflare 대역이 아니면 무시된다.

## 2. Cloudflare 대시보드

| 항목 | 값 | 이유 |
|---|---|---|
| SSL/TLS 모드 | Full (strict) | 원 서버(Caddy) 인증서를 검증한다 |
| Rocket Loader | 끔 | 스크립트를 바꿔 넣는다. CSP(`script-src 'self'`)에 막혀 화면이 깨진다 |
| Email Address Obfuscation | 끔 | 페이지에 스크립트를 넣는다 |
| Web Analytics(RUM) 자동 삽입 | 끔 | 외부 스크립트. CSP 위반 |
| Cache Rule | `/v1/*`, `/internal-api/*` 캐시 우회 | API 응답을 캐시하지 않는다(민감 응답은 이미 `no-store`) |
| 업로드 크기 | 확인만 | 웹 nginx 한도 20MB < Free 플랜 100MB |

## 3. 원 서버 잠그기 (프록시를 켠 뒤)

443은 Cloudflare 대역에서만 받는다. 그러지 않으면 서버 IP로 직접 들어와 Cloudflare를 우회한다.

```sh
# 예: ufw. 기존 443 허용 규칙을 지우고 Cloudflare 대역만 허용(위 대역 목록 각각)
sudo ufw delete allow 443/tcp
for c in $(curl -s https://www.cloudflare.com/ips-v4) $(curl -s https://www.cloudflare.com/ips-v6); do sudo ufw allow from "$c" to any port 443 proto tcp; done
```

- 80(인증서 갱신)과 SSH는 그대로 둔다. Caddy 인증서 발급 방식에 따라 80도 막을 수 있는지 따로 확인한다.

## 4. 처리방침·처리위탁 문서

같은 날 새 버전으로 낸다(게시된 파일은 고치지 않는다, AGENTS.md §4).

- `data/legal/processing_entrustment/v4.json`: 재위탁에 "Cloudflare: 보안(공격 차단)·전송. 전송 중 요청 내용을 처리하며 저장하지 않음" 추가.
- `data/legal/privacy_policy/v3.json`: 수탁자·국외 이전 표에 Cloudflare(이전 국가, 항목: 접속 기록·전송 중 요청 내용, 목적, 보유 기간)를 Cloudflare 한국 이용자 부속서와 맞춰 적는다.

## 5. 확인

1. 로그인 → `audit.audit_log`의 `login` 행 IP와 `app.auth_session.ip`가 내 실제 공인 IP인지.
2. 서버 IP로 직접 `curl -k https://<서버 IP> -H 'Host: subpa.kr'` → 연결이 막히는지.
3. 브라우저 콘솔에 CSP 위반이 없는지.
4. 미청구 조회 링크로 조회를 끝까지 해 본다(0번을 고른 방식대로 동작하는지).

## 되돌리기

Cloudflare DNS를 회색 구름으로 바꾸면 바로 직접 연결로 돌아간다. 3번 방화벽을 걸어 두었다면 443 전체 허용으로 되돌린다. 1번 Caddy 설정은 남겨 둬도 된다(Cloudflare가 아닌 상대는 상대 주소를 그대로 쓴다).
