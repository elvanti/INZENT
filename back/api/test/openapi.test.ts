import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { AuthDeps } from '../src/auth/config';
import { breakingChanges } from '../src/openapi-diff';

// E6: OpenAPI 자동 생성 + 파괴 변경 검사. 스냅숏 back/api/openapi.json 을 커밋한다.
// API를 바꿨으면: pnpm --filter @bozone/api openapi:write → 파괴 변경이면 API_VERSION을 올리고 커밋 메시지에 이유를 적는다.
const SNAPSHOT = fileURLToPath(new URL('../openapi.json', import.meta.url));

/** 문서 생성용: 경로만 등록하고 실제로 호출하지 않으므로 의존성은 쓰이지 않는다 */
const unused = () => {
  throw new Error('not used in doc generation');
};
const stubAuth: AuthDeps = {
  db: { anon: unused, user: unused, tenant: unused, crypto: unused },
  jwtSecret: new Uint8Array(32),
  pepper: new Uint8Array(32),
  keyProvider: { encrypt: unused, decrypt: unused },
  totpKmsKeyVersion: 1,
  mailer: { send: unused },
  objectStore: { put: unused, get: unused, delete: unused, exists: unused },
  webBaseUrl: 'https://app.example.com',
  allowedOrigins: [],
};

async function generate(): Promise<unknown> {
  const app = await buildApp({ auth: stubAuth });
  await app.ready();
  const spec = app.swagger();
  await app.close();
  return JSON.parse(JSON.stringify(spec));
}

// 앱 조립·문서 생성이 느린 기기(병렬 실행 중 수 초)라 한 번만 만들고 시간 한도를 넉넉히 둔다
let generated: unknown;
beforeAll(async () => {
  generated = await generate();
}, 60_000);

describe('OpenAPI 스냅숏', () => {
  it('생성한 문서 = 커밋된 openapi.json (다르면 파괴 변경 목록과 함께 실패)', () => {
    if (process.env.UPDATE_OPENAPI) writeFileSync(SNAPSHOT, `${JSON.stringify(generated, null, 2)}\n`);
    expect(existsSync(SNAPSHOT), 'back/api/openapi.json 없음 — pnpm --filter @bozone/api openapi:write').toBe(true);
    // 비교는 내용(JSON) 기준 — 파일 서식은 prettier가 맡는다
    const committed: unknown = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
    if (JSON.stringify(committed) !== JSON.stringify(generated)) {
      const breaking = breakingChanges(committed, generated);
      throw new Error(
        breaking.length
          ? `파괴 변경 ${breaking.length}건(의도했다면 API_VERSION을 올리고 openapi:write):\n- ${breaking.join('\n- ')}`
          : 'API 문서가 바뀜(비파괴) — pnpm --filter @bozone/api openapi:write 로 스냅숏을 갱신해 커밋',
      );
    }
  });

  it('/v1/health 가 문서에 있다', () => {
    expect(Object.keys((generated as { paths: Record<string, unknown> }).paths)).toContain('/v1/health');
  });
});

const op = (responses: unknown, extra: Record<string, unknown> = {}) => ({ responses, ...extra });
const res200 = (schema: unknown) => ({ 200: { content: { 'application/json': { schema } } } });
const spec = (paths: Record<string, unknown>) => ({ openapi: '3.1.0', paths });
const user = {
  type: 'object',
  required: ['id', 'name'],
  properties: { id: { type: 'string' }, name: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } },
};

describe('breakingChanges', () => {
  const base = spec({ '/v1/u': { get: op(res200(user)) } });
  it('같으면 없음, 필드 추가는 비파괴', () => {
    expect(breakingChanges(base, base)).toEqual([]);
    const added = { ...user, properties: { ...user.properties, extra: { type: 'number' } } };
    expect(breakingChanges(base, spec({ '/v1/u': { get: op(res200(added)) }, '/v1/new': { get: op(res200(user)) } }))).toEqual([]);
  });
  it('작업·응답 상태·응답 필드 삭제, 필수 해제, 타입 변경은 파괴', () => {
    expect(breakingChanges(base, spec({}))).toEqual(['GET /v1/u: 작업 삭제']);
    expect(breakingChanges(base, spec({ '/v1/u': { get: op({ 201: {} }) } }))).toEqual(['GET /v1/u 200: 응답 상태 삭제']);
    const noName = { ...user, required: ['id'], properties: { id: user.properties.id } };
    expect(breakingChanges(base, spec({ '/v1/u': { get: op(res200(noName)) } }))).toEqual(['GET /v1/u 200.name: 응답 필드 삭제']);
    const optional = { ...user, required: ['id'] };
    expect(breakingChanges(base, spec({ '/v1/u': { get: op(res200(optional)) } }))).toEqual(['GET /v1/u 200.name: 응답 필드가 선택으로 바뀜']);
    const idNum = { ...user, properties: { ...user.properties, id: { type: 'number' } } };
    expect(breakingChanges(base, spec({ '/v1/u': { get: op(res200(idNum)) } }))[0]).toContain('응답 타입 변경');
  });
  it('새 필수 매개변수·필수 본문 필드는 파괴, 선택 추가는 비파괴', () => {
    const body = (required: string[]) => ({
      required: true,
      content: { 'application/json': { schema: { type: 'object', required, properties: { a: { type: 'string' }, b: { type: 'string' } } } } },
    });
    const before = spec({ '/v1/u': { post: op(res200(user), { requestBody: body(['a']) }) } });
    expect(breakingChanges(before, spec({ '/v1/u': { post: op(res200(user), { requestBody: body(['a', 'b']) }) } }))).toEqual([
      'POST /v1/u body.b: 새 필수 요청 필드',
    ]);
    const withParam = (required: boolean) => spec({ '/v1/u': { post: op(res200(user), { requestBody: body(['a']), parameters: [{ in: 'query', name: 'q', required }] }) } });
    expect(breakingChanges(before, withParam(false))).toEqual([]);
    expect(breakingChanges(before, withParam(true))).toEqual(['POST /v1/u: 새 필수 매개변수 query.q']);
  });
});
