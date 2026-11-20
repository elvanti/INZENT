// jobs 설정(환경 변수). api config 와 같은 형식: 잘못되면 명령을 시작하기 전에 멈추고, 오류에는 변수 이름과 이유만 적는다(값 출력 금지).
// 접속 URL 은 명령마다 다른 역할이다(D-029, back/jobs/README.md 역할 표). 어느 URL 이 필요한지는 명령이 정한다(requireUrl).
// zod 대신 직접 검사한다: jobs 패키지에 zod 의존성이 없다(R44 시점 의존성 추가 금지). 의존성이 생기면 같은 키로 zod 스키마로 바꾼다.

export interface Config {
  /** 마이그레이터 LOGIN 역할(bz_owner 구성원) 접속 URL: migrate·bootstrap·seed:import */
  BZ_DB_URL_MIGRATOR?: string;
  /** bz_jobs LOGIN 접속 URL: audit:verify·outbox:dispatch */
  BZ_DB_URL_JOBS?: string;
  /** seed:import --dir 기본값(번들 실행 시 저장소 data/ 위치, D-046) */
  BZ_DATA_DIR?: string;
  /** bootstrap 이 넣는 ref.kms_key_version.id(api 의 같은 이름 변수와 같은 값) */
  BZ_TOTP_KMS_VERSION: number;
}

export type DbUrlKey = 'BZ_DB_URL_MIGRATOR' | 'BZ_DB_URL_JOBS';

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const issues: string[] = [];
  const url = (k: DbUrlKey): string | undefined => {
    const v = env[k] || undefined;
    if (v === undefined) return undefined;
    if (!URL.canParse(v) || !/^postgres(ql)?:$/.test(new URL(v).protocol))
      issues.push(`${k}: postgres:// 형식 URL이어야 한다`);
    return v;
  };
  const cfg: Config = {
    BZ_DB_URL_MIGRATOR: url('BZ_DB_URL_MIGRATOR'),
    BZ_DB_URL_JOBS: url('BZ_DB_URL_JOBS'),
    BZ_DATA_DIR: env.BZ_DATA_DIR || undefined,
    BZ_TOTP_KMS_VERSION: env.BZ_TOTP_KMS_VERSION ? Number(env.BZ_TOTP_KMS_VERSION) : 1,
  };
  if (!Number.isInteger(cfg.BZ_TOTP_KMS_VERSION) || cfg.BZ_TOTP_KMS_VERSION < 1 || cfg.BZ_TOTP_KMS_VERSION > 32767)
    issues.push('BZ_TOTP_KMS_VERSION: 1~32767 정수');
  if (issues.length) throw new ConfigError(`설정 오류: ${issues.join('; ')}`);
  return cfg;
}

export function requireUrl(cfg: Config, key: DbUrlKey, cmd: string): string {
  const v = cfg[key];
  if (!v) throw new ConfigError(`설정 오류: ${key}: ${cmd}에 필요`);
  return v;
}
