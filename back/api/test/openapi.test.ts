import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { AuthDeps } from '../src/auth/config';
import { breakingChanges } from '../src/openapi-diff';

// E6: OpenAPI 자동 생성 + 파괴 변경 검사. 스냅숏 back/api/openapi.json 을 커밋한다.
// API를 바꿨으면: pnpm --filter @inzent/api openapi:write → 파괴 변경이면 API_VERSION을 올리고 커밋 메시지에 이유를 적는다.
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
    expect(existsSync(SNAPSHOT), 'back/api/openapi.json 없음 — pnpm --filter @inzent/api openapi:write').toBe(true);
    // 비교는 내용(JSON) 기준 — 파일 서식은 prettier가 맡는다
    const committed: unknown = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
    if (JSON.stringify(committed) !== JSON.stringify(generated)) {
      const breaking = breakingChanges(committed, generated);
      throw new Error(
        breaking.length
          ? `파괴 변경 ${breaking.length}건(의도했다면 API_VERSION을 올리고 openapi:write):\n- ${breaking.join('\n- ')}`
          : 'API 문서가 바뀜(비파괴) — pnpm --filter @inzent/api openapi:write 로 스냅숏을 갱신해 커밋',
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
    const noName = { ...user, required: ['id'], properties: { id: user.properties.id, tags: user.properties.tags } };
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
  it('선택 응답 필드 삭제, 요청 배열 항목·매개변수 타입·필수화, 조합 대안 변경은 파괴 / 본문 없던 작업에 선택 본문은 비파괴', () => {
    const noTags = { ...user, properties: { id: user.properties.id, name: user.properties.name } };
    expect(breakingChanges(base, spec({ '/v1/u': { get: op(res200(noTags)) } }))).toEqual(['GET /v1/u 200.tags: 응답 필드 삭제']);
    const bodyOf = (schema: unknown, required = true) => ({ required, content: { 'application/json': { schema } } });
    const arr = (t: string) => spec({ '/v1/u': { post: op(res200(user), { requestBody: bodyOf({ type: 'array', items: { type: t } }) }) } });
    expect(breakingChanges(arr('string'), arr('integer'))[0]).toContain('body[]: 요청 타입 변경');
    const param = (type: string, required: boolean) =>
      spec({ '/v1/u': { get: op(res200(user), { parameters: [{ in: 'query', name: 'q', required, schema: { type } }] }) } });
    expect(breakingChanges(param('string', false), param('integer', false))[0]).toContain('param query.q: 요청 타입 변경');
    expect(breakingChanges(param('string', false), param('string', true))).toEqual(['GET /v1/u: 매개변수가 필수로 바뀜 query.q']);
    const anyOf = (t: string) => spec({ '/v1/u': { post: op(res200(user), { requestBody: bodyOf({ anyOf: [{ type: t }, { type: 'null' }] }) }) } });
    expect(breakingChanges(anyOf('string'), anyOf('integer'))[0]).toContain('요청 대안 삭제');
    // 짝지은 대안 안쪽(nullable 객체의 필드)도 본다, 대안 순서만 바뀐 것은 비파괴
    const nullable = (schema: unknown, order = 1) => spec({ '/v1/u': { get: op(res200({ anyOf: order ? [schema, { type: 'null' }] : [{ type: 'null' }, schema] })) } });
    expect(breakingChanges(nullable(user), nullable(noTags))).toEqual(['GET /v1/u 200<anyOf:"object">.tags: 응답 필드 삭제']);
    expect(breakingChanges(nullable(user), nullable(user, 0))).toEqual([]);
    // allOf 는 합친 한 스키마로: 응답 구성원의 필드가 빠지면 파괴, 같은 모양을 allOf 로 나눠 쓰는 것은 비파괴
    const split = { allOf: [{ type: 'object', required: ['id'], properties: { id: user.properties.id } }, { type: 'object', required: ['name'], properties: { name: user.properties.name, tags: user.properties.tags } }] };
    expect(breakingChanges(base, spec({ '/v1/u': { get: op(res200(split)) } }))).toEqual([]);
    const splitNoTags = { allOf: [split.allOf[0], { ...split.allOf[1], properties: { name: user.properties.name } }] };
    expect(breakingChanges(base, spec({ '/v1/u': { get: op(res200(splitNoTags)) } }))).toEqual(['GET /v1/u 200.tags: 응답 필드 삭제']);
    // allOf 구성원 둘이 같은 속성을 정의하면 둘 다 걸린다(뒤 정의가 앞의 필수 필드를 지우지 않게)
    const reqAll = (req2: string[]) => spec({ '/v1/u': { post: op(res200(user), { requestBody: bodyOf({ allOf: [
      { type: 'object', properties: { p: { type: 'object', required: ['a'], properties: { a: { type: 'string' } } } } },
      { type: 'object', properties: { p: { type: 'object', required: req2, properties: { b: { type: 'string' } } } } },
    ] }) }) } });
    expect(breakingChanges(reqAll([]), reqAll(['b']))).toEqual(['POST /v1/u body.p.b: 새 필수 요청 필드']);
    // 대안 순서가 바뀌고 하나만 달라졌으면 그 하나의 변경만 알린다
    const two = (x: unknown) => spec({ '/v1/u': { get: op(res200({ anyOf: x })) } });
    const small = { type: 'object', properties: { k: { type: 'string' } } };
    expect(breakingChanges(two([user, small]), two([{ ...small }, noTags]))).toEqual(['GET /v1/u 200<anyOf:"object">.tags: 응답 필드 삭제']);
    const noBody = spec({ '/v1/u': { post: op(res200(user)) } });
    expect(breakingChanges(noBody, spec({ '/v1/u': { post: op(res200(user), { requestBody: bodyOf({ type: 'object' }, false) }) } }))).toEqual([]);
  });
});
