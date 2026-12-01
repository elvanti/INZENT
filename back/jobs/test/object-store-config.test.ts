// refactor/dedup-back.md D1: jobs 의 객체 저장소 운영 규칙을 api 와 같게(BZ_ENV=production 이면 BZ_OBJECT_STORE=s3 필수).
// 저장소 없이 key:shred 가 성공(exit 0)으로 끝나면 파기된 키의 암호문 객체가 영구히 남는데 크론은 초록으로 보인다.
import { describe, expect, it } from 'vitest';
import { ConfigError, loadObjectStore } from '../src/config';

const S3 = { BZ_OBJECT_STORE: 's3', BZ_S3_BUCKET: 'bz-objects' };
const load = (env: Record<string, string>) => {
  try {
    return { store: loadObjectStore(env, { warn: () => undefined }), error: undefined };
  } catch (e) {
    return { store: undefined, error: e as Error };
  }
};

describe('loadObjectStore 운영 규칙(D1, api config 와 같게)', () => {
  it.each([
    ['저장소 설정 없음', {}],
    ['BZ_OBJECT_STORE=fs 명시(디렉터리 없음)', { BZ_OBJECT_STORE: 'fs' }],
    ['fs + BZ_OBJECT_DIR', { BZ_OBJECT_STORE: 'fs', BZ_OBJECT_DIR: '/srv/objects' }],
    ['BZ_OBJECT_DIR 만', { BZ_OBJECT_DIR: '/srv/objects' }],
  ])('운영에서 %s → ConfigError(BZ_OBJECT_STORE=s3 필수)', (_name, env) => {
    const r = load({ BZ_ENV: 'production', ...env });
    expect(r.error).toBeInstanceOf(ConfigError);
    expect(r.error?.message).toMatch(/BZ_OBJECT_STORE.*s3/);
  });

  it('운영에서 s3 설정이 있으면 s3 저장소', () => {
    expect(load({ BZ_ENV: 'production', ...S3 }).store).toMatchObject({ kind: 's3', s3: { bucket: 'bz-objects' } });
  });

  it('개발·테스트는 그대로: 설정 없으면 null(객체 삭제 대기), BZ_OBJECT_DIR 이면 fs', () => {
    for (const BZ_ENV of ['development', 'test']) {
      expect(load({ BZ_ENV }).store).toBeNull();
      expect(load({ BZ_ENV, BZ_OBJECT_DIR: '/tmp/o' }).store).toEqual({ kind: 'fs', dir: '/tmp/o' });
    }
    expect(load({}).store).toBeNull();
  });
});
