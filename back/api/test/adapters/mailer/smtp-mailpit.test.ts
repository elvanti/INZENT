// 실제 SMTP(mailpit) 통합 테스트. BZ_SMTP_TEST_URL 이 있을 때만 돈다(없으면 skip).
//   BZ_SMTP_TEST_URL=smtp://127.0.0.1:1025 BZ_MAILPIT_API_URL=http://127.0.0.1:8025 npx vitest run back/api/test/adapters/mailer
// 개발 서버(PGlite)를 smtp 메일러로 띄워 비밀번호 재설정·조직 초대 메일이 mailpit 에 도착하는지 본다.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../../src/config';
import { startServer, type Server } from '../../../src/server';

const smtp = process.env.BZ_SMTP_TEST_URL ? new URL(process.env.BZ_SMTP_TEST_URL) : undefined;
const api = process.env.BZ_MAILPIT_API_URL ?? 'http://127.0.0.1:8025';
const key = (n: number) => Buffer.alloc(32, n).toString('base64url');

async function inbox(to: string): Promise<{ Subject: string; ID: string }[]> {
  const r = await fetch(`${api}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
  return ((await r.json()) as { messages: { Subject: string; ID: string }[] }).messages;
}
async function waitFor(to: string, subject: string) {
  for (let i = 0; i < 50; i++) {
    const hit = (await inbox(to)).find((m) => m.Subject === subject);
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`mailpit 에 '${subject}' 메일이 오지 않았다`);
}

describe.skipIf(!smtp)('SmtpMailer(실제 mailpit): 재설정·초대 메일 수신', { timeout: 120_000 }, () => {
  let s: Server;
  const dir = mkdtempSync(join(tmpdir(), 'bz-mail-'));
  const stamp = Date.now();
  beforeAll(async () => {
    s = await startServer(
      loadConfig({
        BZ_JWT_SECRET: key(1),
        BZ_PEPPER: key(2),
        BZ_TOTP_KEY: key(3),
        BZ_WEB_BASE_URL: 'https://app.example.com',
        BZ_ALLOWED_ORIGINS: 'https://app.example.com',
        BZ_DEV_PGLITE: '1',
        BZ_LOG_LEVEL: 'error',
        BZ_OBJECT_DIR: dir,
        BZ_MAILER: 'smtp',
        BZ_SMTP_HOST: smtp!.hostname,
        BZ_SMTP_PORT: smtp!.port || '1025',
        BZ_MAIL_FROM: 'INZENT <no-reply@example.com>',
        BZ_SMTP_REQUIRE_TLS: '0', // mailpit 은 TLS 없음(loopback 에서만 허용)
      }),
    );
  }, 120_000);
  afterAll(async () => {
    await s?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('비밀번호 재설정 메일이 도착하고 본문에 재설정 링크가 있다', async () => {
    const email = `reset-${stamp}@example.com`;
    await s.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: 'correct horse battery', name: 'r' } });
    const r = await s.app.inject({ method: 'POST', url: '/v1/auth/password-reset/request', payload: { email } });
    expect(r.statusCode).toBe(202);
    const m = await waitFor(email, '[보존] 비밀번호 재설정');
    const body = (await (await fetch(`${api}/api/v1/message/${m.ID}`)).json()) as { Text: string };
    expect(body.Text).toMatch(/https:\/\/app\.example\.com\/reset-password#token=\S{20,}/);
  });

  it('조직 초대 메일이 도착한다', async () => {
    const owner = `owner-${stamp}@example.com`;
    const invitee = `invitee-${stamp}@example.com`;
    const su = (await s.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: owner, password: 'correct horse battery', name: 'o' } })).json();
    const l = (await s.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: owner, password: 'correct horse battery' } })).json().accessToken;
    const tok = (await s.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: { authorization: `Bearer ${l}` }, payload: { tenantId: su.tenantId } })).json().accessToken;
    const inv = await s.app.inject({
      method: 'POST',
      url: '/v1/tenant/invitations',
      headers: { authorization: `Bearer ${tok}` },
      payload: { email: invitee, role: 'planner' },
    });
    expect(inv.statusCode).toBe(201);
    await waitFor(invitee, '[보존] 조직 초대');
  });
});
