// R52 compose 검사(docker 없는 환경의 `docker compose config` 대용 + 보안 규칙).
// - YAML 파싱(병합 키 <<)
// - MIGRATOR(스키마 소유자급) URL 은 일회성 작업 서비스 jobs 에만(R44-S1·R43-1)
// - B-1: nginx(web) 주소 고정, api 신뢰 프록시는 그 주소 /32 하나, nginx set_real_ip_from = 게이트웨이
// - 모든 서비스 read_only·cap_drop ALL·no-new-privileges, 게시 포트는 127.0.0.1 에만
// - 비밀은 /run/secrets 파일로만(BZ_*_FILE ↔ secrets 선언 일치), 값을 env 에 직접 쓰지 않는다
// - S5: env_file 금지(내용을 정적 검사할 수 없어 MIGRATOR 분리를 우회한다), cap_add 허용 목록, BZ_ENV 필수
// - S4: pg_hba 용 고정 주소
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ENV_KEYS as API_ENV_KEYS } from '../../back/api/src/config.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => parse(readFileSync(`${root}${p}`, 'utf8'), { merge: true });
const base = read('infra/compose/compose.yml');
// 운영 덧붙임(compose.production.yml): compose 병합 규칙대로 environment 는 덮어쓰고 secrets 는 합친다
const prod = read('infra/compose/compose.production.yml');
const withProd = Object.fromEntries(
  Object.entries(base.services).map(([n, s]) => {
    const o = prod.services?.[n];
    if (!o) return [n, s];
    return [
      n,
      {
        ...s,
        ...o,
        environment: { ...s.environment, ...o.environment },
        secrets: [...new Set([...(s.secrets ?? []), ...(o.secrets ?? [])])],
      },
    ];
  }),
);
const allSecrets = { ...base.secrets, ...prod.secrets };
const merged = withProd;
const variants = { 공통: base.services, 운영: withProd };

// 비밀 값을 가진 변수(R43 SECRET_KEYS + jobs): env 에 직접 쓰면 안 되고 _FILE 로만
const SECRET_ENV = [
  'BZ_JWT_SECRET',
  'BZ_PEPPER',
  'BZ_DEVICE_CODE_PEPPER',
  'BZ_TOTP_KEY',
  'BZ_DB_URL_APP',
  'BZ_DB_URL_CRYPTO',
  'BZ_DB_URL_JOBS',
  'BZ_DB_URL_MIGRATOR',
  'BZ_SMTP_PASSWORD',
  'BZ_S3_ACCESS_KEY_ID',
  'BZ_S3_SECRET_ACCESS_KEY',
  // KEK(SE-06): 로컬 마스터키·KMS 자격은 파일(_FILE)로만
  'BZ_KEK_LOCAL_KEY',
  'BZ_KMS_ACCESS_KEY_ID',
  'BZ_KMS_SECRET_ACCESS_KEY',
  // 공공데이터포털 인증키(public-refresh)
  'BZ_DATA_GO_KR_KEY',
];

describe('compose(R52)', () => {
  it('YAML 로 읽히고 서비스가 있다', () => {
    expect(Object.keys(base.services).sort()).toEqual([
      'admin-api',
      'api',
      'audit-verify',
      'jobs',
      'public-refresh',
      'seaweedfs',
      'web',
    ]);
  });

  it.each(Object.entries(variants))('%s: MIGRATOR URL 은 jobs(일회성 작업)에만 있다', (_n, services) => {
    for (const [name, s] of Object.entries(services)) {
      const env = Object.keys(s.environment ?? {});
      const hasMigrator = env.some((k) => k.includes('MIGRATOR')) || (s.secrets ?? []).includes('db_url_migrator');
      expect([name, hasMigrator]).toEqual([name, name === 'jobs']);
    }
    // jobs 는 profile 로 분리된 일회성 작업이고 상주하지 않는다
    expect(services.jobs.profiles).toEqual(['ops']);
    expect(services.jobs.restart).toBe('no');
    // 상주·주기 작업은 JOBS URL 만
    for (const n of ['audit-verify', 'public-refresh'])
      expect(services[n].environment.BZ_DB_URL_JOBS_FILE, n).toBe('/run/secrets/db_url_jobs');
  });

  it('KEK: 공급자는 기본값 없이 필수, jobs·audit-verify 에는 KEK 설정이 없다', () => {
    expect(base.services.api.environment.BZ_KEK_PROVIDER).toMatch(/^\$\{BZ_KEK_PROVIDER:\?/);
    for (const n of ['jobs', 'audit-verify', 'public-refresh']) {
      expect(base.services[n].secrets ?? [], n).not.toContain('kek_local_key');
      expect(
        Object.keys(base.services[n].environment).some((k) => k.includes('KEK')),
        n,
      ).toBe(false);
    }
  });

  it.each(Object.entries(variants))(
    '%s: 비밀은 /run/secrets 파일로만 — env 에 값 없음, _FILE 경로와 secrets 선언이 맞다',
    (_n, services) => {
      for (const [name, s] of Object.entries(services)) {
        const env = s.environment ?? {};
        for (const k of SECRET_ENV) expect([name, k, k in env]).toEqual([name, k, false]);
        for (const [k, v] of Object.entries(env).filter(([k]) => k.endsWith('_FILE'))) {
          const m = /^\/run\/secrets\/([a-z0-9_.]+)$/.exec(String(v));
          expect(m, `${name}.${k}`).not.toBeNull();
          expect(s.secrets, `${name}: ${k} 의 비밀 ${m[1]} 이 secrets 에 없다`).toContain(m[1]);
        }
        for (const sec of s.secrets ?? [])
          expect(Object.keys(allSecrets), `${name}: ${sec} 최상위 선언`).toContain(sec);
      }
      for (const [n, def] of Object.entries(allSecrets))
        expect(def.file, n).toMatch(/^\$\{BZ_SECRETS_DIR:-\.\/secrets\}\//);
    },
  );

  it('B-1: web(nginx) 주소 고정, api 신뢰 프록시 = 그 주소 /32, nginx set_real_ip_from = 게이트웨이', () => {
    const net = base.networks.bozone.ipam.config[0];
    expect(net).toEqual({ subnet: '172.31.250.0/24', gateway: '172.31.250.1', ip_range: '172.31.250.128/25' });
    const webIp = base.services.web.networks.bozone.ipv4_address;
    expect(webIp).toBe('172.31.250.10');
    expect(merged.api.environment.BZ_TRUST_PROXY_CIDRS).toBe(`${webIp}/32`);
    const nginx = readFileSync(`${root}front/nginx/default.conf`, 'utf8');
    expect([...nginx.matchAll(/^set_real_ip_from\s+([^;]+);/gm)].map((m) => m[1])).toEqual([net.gateway]);
    expect(nginx).toMatch(/http:\/\/api:8080/); // nginx 가 부르는 이름 = compose 서비스 이름
  });

  it.each(Object.entries(variants))(
    '%s: 모든 서비스 read_only·cap_drop ALL·no-new-privileges, 게시 포트는 127.0.0.1 에만',
    (_n, services) => {
      for (const [name, s] of Object.entries(services)) {
        expect([name, s.read_only, s.cap_drop, s.security_opt]).toEqual([
          name,
          true,
          ['ALL'],
          ['no-new-privileges:true'],
        ]);
        for (const p of s.ports ?? [])
          expect([name, String(p)]).toEqual([name, expect.stringMatching(/^127\.0\.0\.1:/)]);
      }
      expect(base.services.api.ports).toBeUndefined(); // api 는 게시하지 않는다(web 만 닿는다)
    },
  );

  it.each(Object.entries(variants))('%s: env_file 을 쓰지 않는다(S5)', (_n, services) => {
    for (const [name, s] of Object.entries(services)) expect([name, s.env_file]).toEqual([name, undefined]);
  });

  // 예외는 근거와 함께 여기에만 적는다
  const CAP_ADD = {
    // 이미지 entrypoint 가 root 로 시작해 /data 소유권을 맞추고(chown) su-exec 로 seaweed 사용자로 내려간다(setuid·setgid).
    // profile s3-local 의 로컬 저장소 전용이고 외부 미게시, 앱 비밀이 없다(s3_config 만)
    seaweedfs: ['CHOWN', 'DAC_OVERRIDE', 'SETGID', 'SETUID'],
  };
  it.each(Object.entries(variants))('%s: cap_add 는 허용 목록만(S5)', (_n, services) => {
    for (const [name, s] of Object.entries(services))
      expect([name, [...(s.cap_add ?? [])].sort()]).toEqual([name, CAP_ADD[name] ?? []]);
  });

  const APP = ['api', 'jobs', 'audit-verify', 'public-refresh'];
  it('BZ_ENV: 모든 앱 서비스에 기본값 없이 필수(S1)', () => {
    for (const n of APP) expect(base.services[n].environment.BZ_ENV, n).toMatch(/^\$\{BZ_ENV:\?[^}]*\}$/);
    // 앱이 아닌 서비스에 BZ_ENV 를 흘리지 않고, 앱 서비스 목록이 빠지지 않았는지(새 jobs 이미지 서비스는 APP 에 넣는다)
    const usesApp = Object.entries(merged).filter(([, s]) => /bozone-(api|jobs)/.test(String(s.image)));
    expect(usesApp.map(([n]) => n).sort()).toEqual([...APP].sort());
  });

  it('S4: api·admin-api·jobs 계열은 pg_hba 용 고정 주소(서로 다르고 서브넷 안)', () => {
    const ips = Object.fromEntries(
      Object.entries(base.services)
        .filter(([, s]) => s.networks?.bozone?.ipv4_address)
        .map(([n, s]) => [n, s.networks.bozone.ipv4_address]),
    );
    expect(ips).toEqual({
      web: '172.31.250.10',
      api: '172.31.250.11',
      'admin-api': '172.31.250.12',
      jobs: '172.31.250.20',
      'audit-verify': '172.31.250.21',
      // 같은 bz_jobs 주소(pg_hba). 시각을 나눠 돌린다(docs/public-data-refresh.md)
      'public-refresh': '172.31.250.21',
    });
    // S7: 고정 주소는 전부 서브넷 안·동적 할당 범위(ip_range) 밖이고 게이트웨이가 아니다
    const net = base.networks.bozone.ipam.config[0];
    const n = (ip) => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0);
    const inCidr = (ip, cidr) => {
      const [b, len] = cidr.split('/');
      const size = 2 ** (32 - Number(len));
      return Math.floor(n(ip) / size) === Math.floor(n(b) / size);
    };
    for (const [svc, ip] of Object.entries(ips)) {
      expect([svc, inCidr(ip, net.subnet), inCidr(ip, net.ip_range), ip === net.gateway]).toEqual([
        svc,
        true,
        false,
        false,
      ]);
    }
  });

  // compose 의 env 키가 앱이 읽는 이름인지(오타면 값이 조용히 무시되고 기본값으로 돈다). jobs 는 스키마가 없어 소스의 문자열로 대조
  it('compose env 키는 앱이 읽는 이름이다(api: config 스키마, jobs 계열: jobs 소스)', () => {
    const jobsSrc = ['config.ts', 'cli.ts'].map((f) => readFileSync(`${root}back/jobs/src/${f}`, 'utf8')).join('\n');
    // jobs 가 읽지 않지만 api 와 함께 쓰는 anchor(x-app-env)로 들어와 무해한 것(jobs 는 로그 레벨 없이 JSON 줄을 쓴다)
    const JOBS_IGNORED = ['BZ_LOG_LEVEL'];
    const unknown = [];
    for (const [name, s] of Object.entries(merged)) {
      if (!/bozone-(api|jobs)/.test(String(s.image))) continue;
      for (const k of Object.keys(s.environment ?? {})) {
        const base = k.replace(/_FILE$/, ''); // 비밀 `_FILE` 은 readSecretFiles 가 키 이름에 붙여 읽는다
        const known =
          name === 'api'
            ? API_ENV_KEYS.includes(k)
            : JOBS_IGNORED.includes(k) || new RegExp(`\\b${base}\\b`).test(jobsSrc);
        if (!known) unknown.push(`${name}.${k}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  // .env.example 에 적은 api 설정이 compose 에서 빠지면 서버 env 파일에 넣어도 컨테이너에 닿지 않는다(CODEF 키가 그랬다)
  it('.env.example 의 api 설정은 compose api environment 로 넘긴다', () => {
    const keys = readFileSync(`${root}infra/compose/.env.example`, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split('=')[0]);
    const env = Object.keys(merged.api.environment ?? {});
    const missing = keys.filter((k) => API_ENV_KEYS.includes(k) && !env.includes(k) && !env.includes(`${k}_FILE`));
    expect(missing).toEqual([]);
  });

  it('바깥 이미지는 태그와 digest 를 함께 고정한다', () => {
    for (const s of Object.values(merged).filter((s) => !String(s.image).startsWith('${')))
      expect(s.image).toMatch(/^[a-z0-9./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/);
  });

  it('.env.example 에는 이름만 있고 값이 없다', () => {
    const lines = readFileSync(`${root}infra/compose/.env.example`, 'utf8')
      .split('\n')
      .filter((l) => l.trim() && !l.trim().startsWith('#'));
    expect(lines.length).toBeGreaterThan(10);
    for (const l of lines) expect(l).toMatch(/^[A-Z][A-Z0-9_]*=$/);
  });
});

describe('compose 운영 덧붙임', () => {
  it('운영 api 는 설정 검증이 요구하는 SMTP 비밀번호·KMS 키 ARN·자격을 받는다', () => {
    const env = withProd.api.environment;
    expect(env.BZ_SMTP_PASSWORD_FILE).toBe('/run/secrets/smtp_password');
    expect(env.BZ_KMS_KEY_ID).toMatch(/^\$\{BZ_KMS_KEY_ID:\?/);
    expect(withProd.api.secrets).toEqual(
      expect.arrayContaining(['smtp_password', 'kms_access_key_id', 'kms_secret_access_key']),
    );
    // api·jobs bootstrap 이 같은 TOTP 키 버전을 쓴다
    expect(base.services.api.environment.BZ_TOTP_KMS_VERSION).toBe(base.services.jobs.environment.BZ_TOTP_KMS_VERSION);
  });
});

it('nginx는 암호문과 양식 편집 본문을 API 한도까지 받고 접근 로그에 검색어나 참조 주소를 남기지 않는다', () => {
  const config = readFileSync(`${root}front/nginx/default.conf`, 'utf8').replace(/\s+/g, ' ');
  expect(config).toContain(`client_max_body_size ${20 * 1024 * 1024 + 49};`);
  expect(config).toContain('location = /internal-api/v1/documents { client_max_body_size 20m;');
  expect(config).toContain('location ~ ^/internal-api/v1/(templates|layouts)/[^/]+$ { client_max_body_size 2m;');
  expect(config).toContain("log_format inzent '$request_method $status $body_bytes_sent $request_time';");
  expect(config.match(/access_log [^;]+;/g)).toEqual([
    'access_log /var/log/nginx/access.log inzent;',
    'access_log off;',
  ]);
});
