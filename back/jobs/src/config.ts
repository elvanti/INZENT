// jobs 설정(환경 변수). api config 와 같은 형식: 잘못되면 명령을 시작하기 전에 멈추고, 오류에는 변수 이름과 이유만 적는다(값 출력 금지).
// 접속 URL 은 명령마다 다른 역할이다(D-029, back/jobs/README.md 역할 표). 어느 URL 이 필요한지는 명령이 정한다(requireUrl).
// 비밀(접속 URL)은 `<이름>_FILE` 로도 받는다(R43, api config 의 readSecretFiles 와 같은 규칙. 앱끼리 import 하지 않으려고 복제했다.
// back/server-core(R20)가 생기면 그쪽으로 합친다).
// zod 대신 직접 검사한다: jobs 패키지에 zod 의존성이 없다(R44 시점 의존성 추가 금지). 의존성이 생기면 같은 키로 zod 스키마로 바꾼다.

import type { S3Config } from './s3-object-store.js';
import { readFileSync, statSync } from 'node:fs';

export interface Config {
  /** 마이그레이터 LOGIN 역할(bz_owner 구성원) 접속 URL: migrate·bootstrap·seed:import */
  BZ_DB_URL_MIGRATOR?: string;
  /** bz_jobs LOGIN 접속 URL: audit:verify·outbox:dispatch */
  BZ_DB_URL_JOBS?: string;
  /** seed:import --dir 기본값(번들 실행 시 저장소 data/ 위치, D-046) */
  BZ_DATA_DIR?: string;
  /** bootstrap 이 넣는 ref.kms_key_version.id(api 의 같은 이름 변수와 같은 값) */
  BZ_TOTP_KMS_VERSION: number;
  /** key:shred 가 객체를 지울 파일 저장소 루트(api BZ_OBJECT_DIR 과 같은 값, fs 저장소일 때). 없으면 객체는 남겨 두고 수만 보고 */
  BZ_OBJECT_DIR?: string;
}

export type DbUrlKey = 'BZ_DB_URL_MIGRATOR' | 'BZ_DB_URL_JOBS';

/**
 * 실행 모드(api config 와 같은 값). staging(공개 스테이징, R52-S1)은 production 과 같은 가드를 쓴다.
 * 가드 판정은 반드시 isProdLike 로 한다('production' 직접 비교 금지, test/cli.test.ts 가 검사).
 */
export const BZ_ENVS = ['development', 'staging', 'production', 'test'] as const;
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
export const SECRET_KEYS = ['BZ_DB_URL_MIGRATOR', 'BZ_DB_URL_JOBS'] as const;

/**
 * 빈 문자열 env 는 "없음"으로 본다(스테이징 첫 기동 결함). compose 의 `${X:-}` 는 값이 없으면 빈 문자열을 넘기는데,
 * 그대로 두면 선택 값의 형식 검사(min(1) 등)가 거부한다. 파싱 전에 한 번만 걸러서 필드마다 따로 고치지 않는다.
 * 필수 값이 빈 문자열이면 없음과 같으므로 "필수" 오류가 난다.
 */
export function withoutEmpty(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
}

/** `<이름>_FILE` 을 읽어 `<이름>` 으로 채운다. 동시 지정 거부, 끝 줄바꿈 제거, 열린 권한은 경고. 오류·경고에 내용은 쓰지 않는다. */
export function readSecretFiles(
  env: NodeJS.ProcessEnv,
  keys: readonly string[],
): { env: NodeJS.ProcessEnv; issues: string[]; warnings: string[] } {
  const out: NodeJS.ProcessEnv = { ...env };
  const issues: string[] = [];
  const warnings: string[] = [];
  for (const k of keys) {
    const path = env[`${k}_FILE`];
    if (!path) continue;
    if (env[k]) {
      issues.push(`${k}: env 와 ${k}_FILE 을 동시에 지정할 수 없다`);
      continue;
    }
    let content: string;
    try {
      content = readFileSync(path, 'utf8');
      const mode = statSync(path).mode & 0o777;
      if (process.platform !== 'win32' && mode & 0o077)
        warnings.push(`${k}_FILE: 권한 0${mode.toString(8)} — group·other 가 접근할 수 있다(${path}). 0400 을 권한다`);
    } catch (e) {
      issues.push(`${k}_FILE: 읽을 수 없음(${(e as NodeJS.ErrnoException).code ?? 'error'}) ${path}`);
      continue;
    }
    const value = content.replace(/(\r?\n)+$/, '');
    if (!value) {
      issues.push(`${k}_FILE: 빈 파일 ${path}`);
      continue;
    }
    out[k] = value;
    delete out[`${k}_FILE`];
  }
  return { env: out, issues, warnings };
}

function s3Config(env: NodeJS.ProcessEnv, issues: string[]): S3Config | undefined {
  const bucket = env.BZ_S3_BUCKET || undefined;
  const id = env.BZ_S3_ACCESS_KEY_ID || undefined;
  const secret = env.BZ_S3_SECRET_ACCESS_KEY || undefined;
  const endpoint = env.BZ_S3_ENDPOINT || undefined;
  const pathStyle = env.BZ_S3_FORCE_PATH_STYLE || '0';
  if (!bucket) issues.push('BZ_S3_BUCKET: s3 저장소는 버킷 필수');
  if (!id !== !secret)
    issues.push('BZ_S3_ACCESS_KEY_ID: BZ_S3_ACCESS_KEY_ID·BZ_S3_SECRET_ACCESS_KEY 는 둘 다 주거나 둘 다 비운다');
  if (endpoint && !URL.canParse(endpoint)) issues.push('BZ_S3_ENDPOINT: URL 형식이어야 한다');
  if (pathStyle !== '0' && pathStyle !== '1') issues.push('BZ_S3_FORCE_PATH_STYLE: 0 | 1');
  if (!bucket) return undefined;
  return {
    bucket,
    region: env.BZ_S3_REGION || 'ap-northeast-2',
    ...(endpoint && { endpoint }),
    forcePathStyle: pathStyle === '1',
    ...(id && secret && { credentials: { accessKeyId: id, secretAccessKey: secret } }),
  };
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
  const cfg: Config = {
    BZ_DB_URL_MIGRATOR: url('BZ_DB_URL_MIGRATOR'),
    BZ_DB_URL_JOBS: url('BZ_DB_URL_JOBS'),
    BZ_DATA_DIR: env.BZ_DATA_DIR || undefined,
    BZ_TOTP_KMS_VERSION: env.BZ_TOTP_KMS_VERSION ? Number(env.BZ_TOTP_KMS_VERSION) : 1,
    BZ_OBJECT_DIR: env.BZ_OBJECT_DIR || undefined,
  };
  if (!Number.isInteger(cfg.BZ_TOTP_KMS_VERSION) || cfg.BZ_TOTP_KMS_VERSION < 1 || cfg.BZ_TOTP_KMS_VERSION > 32767)
    issues.push('BZ_TOTP_KMS_VERSION: 1~32767 정수');
  if (issues.length) throw new ConfigError(`설정 오류: ${issues.join('; ')}`);
  return cfg;
}

/** key:shred 저장소 설정. 다른 명령(migrate 등)이 저장소 설정 때문에 막히지 않게 loadConfig 와 나눈다. 없으면 null(객체 삭제 대기) */
export function loadObjectStore(
  raw: NodeJS.ProcessEnv,
  opts: { warn?: (message: string) => void } = {},
): { kind: 's3'; s3: S3Config } | { kind: 'fs'; dir: string } | null {
  const source = withoutEmpty(raw);
  const kind = source.BZ_OBJECT_STORE || 'fs';
  const issues: string[] = [];
  if (!(BZ_ENVS as readonly string[]).includes(source.BZ_ENV || 'development'))
    issues.push(`BZ_ENV: ${BZ_ENVS.join(' | ')}`);
  if (kind !== 'fs' && kind !== 's3') issues.push('BZ_OBJECT_STORE: fs | s3');
  let s3: S3Config | undefined;
  if (kind === 's3') {
    const files = readSecretFiles(source, ['BZ_S3_ACCESS_KEY_ID', 'BZ_S3_SECRET_ACCESS_KEY']);
    for (const w of files.warnings) (opts.warn ?? ((m: string) => console.warn(`설정 경고: ${m}`)))(w);
    issues.push(...files.issues);
    s3 = s3Config(files.env, issues);
  } else if (isProdLike(source.BZ_ENV)) {
    // 운영은 s3 만(api 와 같은 규칙, D1). fs 로 잘못 두면 없는 파일 삭제가 성공해 S3 객체가 남은 채 '삭제됨'으로 기록되고,
    // 아예 비우면 저장소 없음(null)이 되어 파기된 키의 암호문 객체가 영구히 남는데도 명령은 성공으로 보인다
    issues.push('BZ_OBJECT_STORE: 운영에서는 s3 필수(fs·BZ_OBJECT_DIR·미설정 금지)');
  }
  if (issues.length) throw new ConfigError(`설정 오류: ${issues.join('; ')}`);
  if (s3) return { kind: 's3', s3 };
  return source.BZ_OBJECT_DIR ? { kind: 'fs', dir: source.BZ_OBJECT_DIR } : null;
}

export function requireUrl(cfg: Config, key: DbUrlKey, cmd: string): string {
  const v = cfg[key];
  if (!v) throw new ConfigError(`설정 오류: ${key}: ${cmd}에 필요`);
  return v;
}
