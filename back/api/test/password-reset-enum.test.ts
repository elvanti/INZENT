// R42-M1: 비밀번호 재설정 요청이 계정 존재를 드러내지 않는다. 계정 유무·메일 발송 성공/실패/지연과 무관하게
// 같은 202·같은 본문을 돌려주고, 응답은 메일 발송 완료를 기다리지 않는다(시간 차이로 열거되지 않게).
import type { MailMessage, Mailer } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PW, startTestApp, type TestApp } from './support';

type Mode = 'ok' | 'fail' | 'hang';
const state: { mode: Mode; calls: MailMessage[]; release?: () => void } = { mode: 'ok', calls: [] };
const mailer: Mailer = {
  send(m) {
    state.calls.push(m);
    if (state.mode === 'fail') return Promise.reject(Object.assign(new Error('smtp down'), { code: 'ECONNECTION' }));
    if (state.mode === 'hang') return new Promise((resolve) => (state.release = () => resolve({ messageId: 'late' })));
    return Promise.resolve({ messageId: 'ok' });
  },
};

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp({ mailer });
  const r = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'has@x.com', password: PW, name: 'h' } });
  expect(r.statusCode).toBe(201);
}, 120_000);
afterAll(async () => {
  state.release?.();
  await t?.close();
});

const request = (email: string) => t.app.inject({ method: 'POST', url: '/v1/auth/password-reset/request', payload: { email } });
const shape = (r: Awaited<ReturnType<typeof request>>) => ({ status: r.statusCode, body: r.body, type: r.headers['content-type'] });

describe('재설정 요청: 계정 열거 없음(R42-M1)', () => {
  it('계정 있음·없음, 발송 성공·실패에서 상태·본문이 같다(202)', async () => {
    const seen = [];
    for (const mode of ['ok', 'fail'] as const) {
      state.mode = mode;
      seen.push(shape(await request('has@x.com')), shape(await request('none@x.com')));
    }
    expect(seen.every((s) => s.status === 202)).toBe(true);
    expect(new Set(seen.map((s) => JSON.stringify(s))).size).toBe(1);
    // 발송은 계정이 있을 때만 시도된다(메일은 실제 계정에만 간다)
    expect(state.calls.map((m) => m.to)).toEqual(['has@x.com', 'has@x.com']);
  });

  it('응답이 메일 발송 완료를 기다리지 않는다(발송이 끝나지 않아도 202 가 먼저 온다)', async () => {
    state.mode = 'hang';
    state.calls = [];
    const r = await Promise.race([
      request('has@x.com'),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 3_000)),
    ]);
    expect(r).not.toBe('timeout');
    expect((r as Awaited<ReturnType<typeof request>>).statusCode).toBe(202);
    expect(state.calls).toHaveLength(1); // 발송은 시작됐고 아직 끝나지 않았다
    state.release?.();
  });
});
