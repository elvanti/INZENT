# R45★ 클라이언트 IP 신뢰 경계 반박 검토

- 일자: 2026-11-23 / 검증자: reviewer.
- 대상(미커밋): `back/api/src/{config,app,server}.ts`, `back/api/test/{support,trust-proxy,secret-files}.test.ts`, `docs/api/environment.md`. back/jobs·0022는 제외했다.
- 기준: plan/tasks.md R45 행·done_when(:326), refactor/plan-review.md H4, D-043.

## 판정: **PASS (차단 0, 권고 5)**. P1은 오픈 전 반영을 권한다

done_when 세 가지(비신뢰 위조 XFF 무시 4곳, 신뢰 대역 반영, 외부 preflight 허용 0)는 코드와 테스트로 충족된다. 남은 위험은 **설정이 틀렸을 때 조용히 지나가는 경로**들이다(P1·P2·P3).

## 실행

| 명령 | 결과 |
|---|---|
| `npx vitest run back/api` | 382 passed, 8 skipped, exit 0 |
| `pnpm lint` / `pnpm typecheck` | exit 0 / exit 0 |
| Fastify 5.12.8 trustProxy 직접 재현(scratchpad `r45/probe.mjs`, CIDR `172.30.0.0/24, fd00::/64`) | 아래 표 |

| 경우(연결 상대 → XFF) | req.ip | 판정 |
|---|---|---|
| 외부 203.0.113.9, XFF 없음 / XFF `1.2.3.4` | 203.0.113.9 / 203.0.113.9 | 맞다(비신뢰면 XFF를 무시) |
| nginx 172.30.0.2 → `198.51.100.7`(덮어쓰기) | 198.51.100.7 | 맞다 |
| nginx → `6.6.6.6, 198.51.100.7`(덧붙인 경우, 왼쪽 위조) | 198.51.100.7 | 맞다. 오른쪽부터 신뢰 대역이 아닌 첫 주소 |
| nginx → `6.6.6.6, 198.51.100.7, 172.30.0.3`(다중 신뢰 홉) | 198.51.100.7 | 맞다 |
| `::ffff:172.30.0.2`(IPv4-mapped 상대) → `198.51.100.7` | 198.51.100.7 | 맞다. proxy-addr가 mapped를 IPv4 대역과 비교한다 |
| `fd00::2` → `2001:db8::1` | 2001:db8::1 | 맞다 |
| nginx → `6.6.6.6, 172.30.0.99`(실제 클라이언트가 신뢰 대역 안) | **6.6.6.6** | 신뢰 대역 안의 클라이언트에게는 위조가 통한다. compose 내부 subnet이면 외부 클라이언트가 그 안에 있을 수 없으므로 수용한다 |
| nginx → `not-an-ip` | **`not-an-ip`** | P2 |
| nginx → XFF `''` | 172.30.0.2 | 프록시 IP로 떨어진다(무해) |
| nginx + `X-Forwarded-Host: evil.example` | `req.hostname = evil.example` | P3 |
| `0.0.0.0/0`·`::/0` | config는 통과하는데 **Fastify 생성 시 TypeError**(`invalid range on address`) | P4 |

## 반박 항목별

1. **오른쪽부터 벗겨 내는 방식:** 의도와 맞다(위 표). 단 이 방식은 맨 오른쪽 홉(nginx가 넣은 값)을 nginx가 정확히 채운다는 전제에 기댄다. nginx 설정에서 `proxy_set_header X-Forwarded-For`가 빠지면 nginx는 클라이언트의 XFF를 그대로 넘긴다. 그러면 신뢰 연결에서 온 **클라이언트 값이 통째로 req.ip가 된다**. 위조 IP가 불변 감사 체인에 들어가고, 쓰레기 값이면 `::inet` 캐스트가 실패해 500이 난다(P2).
2. **hostname·protocol:**
   - 코드에서 `req.hostname`, `req.protocol`, `req.ips`, `req.host`, `x-forwarded-*`를 쓰는 곳은 0이다(grep). 
   - Origin 검사는 `BZ_ALLOWED_ORIGINS` 고정 목록과 비교하고, 재설정·초대 링크는 `BZ_WEB_BASE_URL`(config)로 만든다. `__Host-rt` 쿠키는 Secure를 고정으로 붙인다. 그래서 **지금은 부작용이 없다**.
   - 다만 신뢰 연결에서는 `X-Forwarded-Host`·`Proto`가 반영된다(재현). 앞으로 누가 `req.hostname`으로 링크나 리다이렉트를 만들면 Host 위조가 된다(P3).
3. **운영에서 빈 값을 경고만 하는 결정: 거부가 낫다(P1).**
   - 비어 있으면 nginx 뒤의 모든 요청이 IP 키 하나로 묶인다. 기본 한도가 `loginPerIp` 100/15분, `resetPerIp` **20/시간**, `keyLossLinkPerIp` 30/15분, `enrollPerIp` 100/시간이다.
   - 그러면 **정상 사용만으로도 서비스 전체가 429에 걸리고**, 공격자 한 명이 아주 적은 요청으로 전체 로그인과 재설정을 막을 수 있다. 감사·세션·서명 증빙의 IP도 전부 nginx 주소가 되어 증거 가치를 잃는다.
   - "직접 받는 구성을 막지 않으려고"라는 이유는 D-044 운영 토폴로지(nginx 뒤)에 없는 경우다. 명시적인 탈출 값으로 충분히 대신할 수 있다.
4. **테스트 품질**
   - 4가지 경우마다 세션·로그인 감사, 재설정 감사·토큰, 서명, 속도 제한 키를 검사한다. 소비처 5곳(rate-limit `ipOf`, audit, session, reset, signature)을 모두 덮는다.
   - 단언은 `host(ip) = want`로 정확하다. 속도 제한은 401/429 순서로 키가 묶이는지 갈리는지를 구분한다.
   - 빠진 경우: 다중 신뢰 홉, IPv6·mapped, 쓰레기 XFF, `X-Forwarded-Host`(P5).
   - "trustProxy: true면 11건 실패"는 재현하지 않았다. 구조상 경우 1·2·4가 실패해야 하므로 주장과 방향이 맞다.
5. **nginx 요건(R51)**
   - XFF 덮어쓰기, subnet 고정, api 포트 비게시, CORS 미부착은 맞고 충분하다.
   - 빠진 것: `X-Forwarded-Host`·`X-Forwarded-Proto`를 nginx가 덮어쓰라는 요건, R51 done_when의 실측 검증(배포 nginx에 위조 XFF를 보내 감사 IP가 실제 주소인지 확인).
   - R56 스테이징은 Caddy·Tailscale 경유다. 그 경로의 CIDR과 Caddy의 XFF 처리(trusted_proxies)도 문서에 넣을 것(P3·P5).

## 권고

| ID | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| P1 | 권고(높음, 오픈 전) | config.ts | 운영에서 빈 값이면 경고만 한다. nginx 뒤에서는 IP 속도 제한이 전역 키 하나가 되어 정상 부하만으로도 서비스 전체가 429에 걸리고, 공격자 한 명이 전 사용자를 차단할 수 있다. 감사 IP도 의미를 잃는다 | 운영에서 비면 **시작 거부**. 직접 노출 구성은 `BZ_TRUST_PROXY_CIDRS=none`처럼 명시한 값으로만 허용한다. 추가로, 비신뢰 상대가 XFF를 보내는 요청이 오면 경고를 한 번 남겨 CIDR 불일치(subnet 변경 등)를 드러낸다 |
| P2 | 권고(중) | rate-limit `ipOf`·audit 등 req.ip 소비 | 신뢰 연결에서 오면 XFF 값이 형식 검증 없이 req.ip가 된다. nginx가 XFF 설정을 빠뜨리면 전부 위조되고, 쓰레기 값이면 `::inet` 캐스트가 실패해 500(로그인·재설정)이 난다 | req.ip를 한 곳(`clientIp(req)`)에서 `isIP` 검사하고, 실패하면 소켓 주소를 쓰고 경고한다. R51 done_when에 "배포 nginx에 위조·쓰레기 XFF → 감사 IP = 실제 주소" 실측을 넣는다 |
| P3 | 권고 | docs/api/environment.md, 코드 규약 | 신뢰 연결의 `X-Forwarded-Host`·`Proto`가 `req.hostname`·`protocol`에 반영된다. 지금은 쓰는 곳이 없지만 앞으로 쓰면 Host 위조가 된다 | nginx 요건에 `proxy_set_header X-Forwarded-Host $host; X-Forwarded-Proto $scheme;`를 추가한다. "URL은 BZ_WEB_BASE_URL로만 만든다, req.hostname·protocol 사용 금지"를 주석이나 lint로 남긴다 |
| P4 | 권고 | config.ts `isCidr` | `0.0.0.0/0`·`::/0`이 config를 통과해 Fastify 생성 시 TypeError로 죽는다(config 오류 형식이 아니다). `0.0.0.0/1`·`10.0.0.0/8` 같은 넓은 대역이나 공인 대역도 받는다 | 접두 길이 0을 거부하고, 사설·ULA·loopback 대역만 허용(또는 넓은 대역은 운영에서 거부)한다. 테스트 1건 |
| P5 | 참고 | trust-proxy.test.ts | 다중 신뢰 홉·IPv6·mapped·쓰레기 XFF·X-Forwarded-Host 경우가 없다 | 위 재현 표의 경우를 config·req.ip 단위 테스트로 추가한다(앱 전체 4곳 반복은 필요 없다) |

## 검증하지 못한 것

- 실제 nginx·compose 네트워크(R51, P5).
- trustProxy: true일 때 테스트가 실패하는 건수(11건).

---

## 재확인 (2026-11-23, 커밋 전 작업 트리)

### 판정: **PASS**. P1~P5 반영 확인. 새 참고 3건

| 항목 | 결과 |
|---|---|
| `npx vitest run back/api` | 391 passed, 8 skipped, exit 0(특성화 테스트 포함) |
| `pnpm lint` | exit 0 |
| P1 | 운영에서 원본 env 값이 비면 `issues`로 시작을 거부한다. `none`만 직접 노출로 허용한다. 비신뢰 상대가 XFF를 보내면 `{ untrustedXff: true }` 표식만 남기고 주소·값은 남기지 않는다 |
| P4 | 접두 하한(v4 /8, v6 /32)으로 `0/0`을 config 오류로 거부한다. 사설(10/8·172.16/12·192.168/16·fc00::/7)·루프백·링크로컬만 받고, 공인 대역은 `BZ_TRUST_PROXY_ALLOW_PUBLIC=1`일 때만 받는다 |

### 확인 질문별

1. **IPv4-mapped 정규화:** 충돌이 없다.
   - 바뀌는 것은 앞으로 기록되는 `inet` 값의 표기(`::ffff:a.b.c.d` → `a.b.c.d`)뿐이다. 감사 체인은 기록할 때 들어온 값으로 해시하고 기존 행을 다시 쓰지 않으므로 검증에 영향이 없다.
   - 특성화 테스트는 inject 기본 주소 127.0.0.1을 쓰고, 전체 통과했다.
   - 같은 클라이언트가 두 속도 제한 키로 갈리던 문제도 없어진다.
2. **연결 주소 대체의 위험: 작다(참고 P6).**
   - 신뢰 대역에서 IP가 아닌 XFF가 오는 것은 nginx가 XFF를 덮어쓰지 않고 클라이언트 값을 그대로 넘기는 오설정일 때뿐이다. 덧붙이는 설정이면 맨 오른쪽이 실제 주소다.
   - 그 오설정이면 공격자는 이미 임의 IP를 골라 한도를 피할 수 있다. XFF가 없는 정상 요청도 전부 nginx IP 키로 묶인다. 쓰레기 값을 보내 nginx 키를 채우는 것은 추가되는 위험이 작다.
   - 대체 대신 400을 주면 키를 오염시키지 않고 오설정도 바로 드러난다. 다만 오설정 자체는 R51 실측이 잡아야 한다.
3. **eslint 규칙:** 일부만 잡는다(참고 P7, stdin fixture로 확인).
   - 잡는 것: `req.hostname`, `request.protocol`, `const { host } = req`(구조 분해), `req['hostname']`.
   - **놓치는 것:** 변수 이름이 다른 경우(`r.hostname`), `reply.request.hostname`.

### 참고

| ID | 내용 | 제안 |
|---|---|---|
| P6 | 쓰레기 XFF를 연결 주소로 대체하면 nginx IP 키에 요청이 섞인다(오설정일 때만, 추가 위험은 작다) | 400 `bad_forwarded_for`로 거부하는 것을 검토한다. 유지한다면 warn 표식으로 감시 경보를 건다 |
| P7 | no-restricted-properties가 객체 이름 `req`·`request`에만 걸린다 | `hostname`·`protocol`은 object를 지정하지 않는 property 전용 제한으로 넓힌다(URL 객체 사용처는 disable 주석). `host`는 일반 이름이라 지금 방식을 유지한다 |
| P8 | 비신뢰 상대의 XFF 경고가 요청마다 남는다. `none` 직접 노출에서는 누구나 로그를 늘릴 수 있다 | 경고를 표본으로 줄이거나 카운터 메트릭으로 바꾼다(낮음) |
