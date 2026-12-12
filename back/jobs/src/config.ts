// jobs 설정(환경 변수). api config 와 같은 형식: 잘못되면 명령을 시작하기 전에 멈추고, 오류에는 변수 이름과 이유만 적는다(값 출력 금지).
// 접속 URL 은 명령마다 다른 역할이다(D-029, back/jobs/README.md 역할 표). 어느 URL 이 필요한지는 명령이 정한다(requireUrl).
// 비밀(접속 URL)은 `<이름>_FILE` 로도 받는다(R43, @inzent/server-core readSecretFiles).
// zod 대신 직접 검사한다: jobs 패키지에 zod 의존성이 없다(R44 시점 의존성 추가 금지). 의존성이 생기면 같은 키로 zod 스키마로 바꾼다.

import { readSecretFiles } from '@inzent/server-core';

export interface Config {
  /** 마이그레이터 LOGIN 역할(bz_owner 구성원) 접속 URL: migrate·bootstrap·seed:import */
  BZ_DB_URL_MIGRATOR?: string;
  /** bz_jobs LOGIN 접속 URL: audit:verify·outbox:dispatch */
  BZ_DB_URL_JOBS?: string;
  /** seed:import --dir 기본값(번들 실행 시 저장소 data/ 위치, D-046) */
  BZ_DATA_DIR?: string;
  /** bootstrap 이 넣는 ref.kms_key_version.id(api 의 같은 이름 변수와 같은 값) */
  BZ_TOTP_KMS_VERSION: number;
  /** 조직 팩스 설정의 팝빌 비밀 키를 여는 서버 키(fax:poll, api 와 같은 값). 없으면 fax:poll 을 못 돌린다 */
  BZ_FAX_CRED_KEY?: Uint8Array;
  /** 공공데이터포털 일반 인증키(Decoding 값). public:refresh 에만 필요 */
  BZ_DATA_GO_KR_KEY?: string;
}

export type DbUrlKey = 'BZ_DB_URL_MIGRATOR' | 'BZ_DB_URL_JOBS';

/**
 * 실행 모드(api config 와 같은 값). staging(공개 스테이징, R52-S1)은 production 과 같은 가드를 쓴다.
 * 가드 판정은 반드시 isProdLike 로 한다('production' 직접 비교 금지, test/cli.test.ts 가 검사).
 */
const BZ_ENVS = ['development', 'staging', 'production', 'test'] as const;
export function isProdLike(env: string | undefined): boolean {
  return env === 'production' || env === 'staging';
}
/**
 * 되돌릴 수 없는 비운영 전용 동작(seed:import --publish-drafts, R52-S6)의 허용 목록. 명시한 값만 허용한다:
 * BZ_ENV 를 빠뜨린 운영(미설정)이나 오타는 거부한다(기본값 development 로 열리지 않게).
 */
export const PUBLISH_DRAFTS_ENVS: readonly string[] = ['development', 'staging', 'test'];

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** 파일로도 받는 비밀(R43). 마이그레이터 URL 은 일회성 배포 작업 컨테이너에만 마운트한다(R44-S1). */
const SECRET_KEYS = ['BZ_DB_URL_MIGRATOR', 'BZ_DB_URL_JOBS', 'BZ_FAX_CRED_KEY', 'BZ_DATA_GO_KR_KEY'] as const;

/**
 * 빈 문자열 env 는 "없음"으로 본다(스테이징 첫 기동 결함). compose 의 `${X:-}` 는 값이 없으면 빈 문자열을 넘기는데,
 * 그대로 두면 선택 값의 형식 검사(min(1) 등)가 거부한다. 파싱 전에 한 번만 걸러서 필드마다 따로 고치지 않는다.
 * 필수 값이 빈 문자열이면 없음과 같으므로 "필수" 오류가 난다.
 */
function withoutEmpty(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
}

export function loadConfig(raw: NodeJS.ProcessEnv, opts: { warn?: (message: string) => void } = {}): Config {
  const source = withoutEmpty(raw);
  const files = readSecretFiles(source, SECRET_KEYS);
  for (const w of files.warnings) (opts.warn ?? ((m: string) => console.warn(`설정 경고: ${m}`)))(w);
  const env = files.env;
  const issues: string[] = [...files.issues];
  // 오타(prod 등)가 가드 밖(비운영)으로 새지 않게 값을 검사한다. 미설정은 development
  if (env.BZ_ENV && !(BZ_ENVS as readonly string[]).includes(env.BZ_ENV)) issues.push(`BZ_ENV: ${BZ_ENVS.join(' | ')}`);
  const url = (k: DbUrlKey): string | undefined => {
    const v = env[k] || undefined;
    if (v === undefined) return undefined;
    if (!URL.canParse(v) || !/^postgres(ql)?:$/.test(new URL(v).protocol))
      issues.push(`${k}: postgres:// 형식 URL이어야 한다`);
    return v;
  };
  let faxKey: Uint8Array | undefined;
  if (env.BZ_FAX_CRED_KEY) {
    faxKey = /^[A-Za-z0-9_-]+={0,2}$/.test(env.BZ_FAX_CRED_KEY)
      ? Buffer.from(env.BZ_FAX_CRED_KEY, 'base64url')
      : undefined;
    if (faxKey?.length !== 32) issues.push('BZ_FAX_CRED_KEY: 정확히 32바이트(base64url)');
  }
  const cfg: Config = {
    BZ_DB_URL_MIGRATOR: url('BZ_DB_URL_MIGRATOR'),
    BZ_DB_URL_JOBS: url('BZ_DB_URL_JOBS'),
    BZ_DATA_DIR: env.BZ_DATA_DIR || undefined,
    BZ_TOTP_KMS_VERSION: env.BZ_TOTP_KMS_VERSION ? Number(env.BZ_TOTP_KMS_VERSION) : 1,
    ...(faxKey && { BZ_FAX_CRED_KEY: faxKey }),
    ...(env.BZ_DATA_GO_KR_KEY && { BZ_DATA_GO_KR_KEY: env.BZ_DATA_GO_KR_KEY.trim() }),
  };
  // 101 부터는 테넌트 KEK 버전 자리다(bootstrap 이 coalesce(max(id), 100) + 1 로 정한다, kms_key_version.id 는 용도 무관 유일)
  if (!Number.isInteger(cfg.BZ_TOTP_KMS_VERSION) || cfg.BZ_TOTP_KMS_VERSION < 1 || cfg.BZ_TOTP_KMS_VERSION > 100)
    issues.push('BZ_TOTP_KMS_VERSION: 1~100 정수(101 이상은 테넌트 KEK 버전)');
  if (issues.length) throw new ConfigError(`설정 오류: ${issues.join('; ')}`);
  return cfg;
}

export function requireUrl(cfg: Config, key: DbUrlKey, cmd: string): string {
  const v = cfg[key];
  if (!v) throw new ConfigError(`설정 오류: ${key}: ${cmd}에 필요`);
  return v;
}
