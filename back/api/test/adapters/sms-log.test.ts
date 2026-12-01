import { describe, expect, it } from 'vitest';
import { applyMessageAdFormat, type SmsMessage } from '@bozone/shared';
import { LogSmsSender, maskPhone } from '../../src/adapters/sms/log';

// D-053 T2-6(FN-050·066): SmsSender 포트 계약 + 로그 어댑터(마스킹·본문 0·광고 규칙 거부)
const profile = { senderNumber: '0212345678' };
const BODY = '홍길동님 서명 링크 https://x.example/sign#t=SECRETTOKEN';
const msg = (o: Partial<SmsMessage> = {}): SmsMessage => ({ to: '010-1234-5678', body: BODY, isAd: false, profile, templateId: 'sign_link', ...o });
const mk = (nowIso = '2026-11-23T12:00:00+09:00') => {
  const lines: string[] = [];
  return { lines, s: new LogSmsSender((l) => lines.push(l), () => Date.parse(nowIso)) };
};

describe('LogSmsSender', () => {
  it('maskPhone', () => {
    expect(maskPhone('01012345678')).toBe('010-****-5678');
    expect(maskPhone('010-123-4567')).toBe('010-***-4567');
    expect(maskPhone('1234')).toBe('****');
  });

  it('거래성 문자는 messageId 를 돌려주고, 로그에 마스킹 번호·길이·템플릿 id 만 남는다(본문·토큰·전체 번호 0)', async () => {
    const { s, lines } = mk();
    const r = await s.send(msg());
    expect(r).toEqual({ ok: true, messageId: 'dev-sms-1' });
    const log = lines.join('\n');
    expect(log).toContain('010-****-5678');
    expect(log).toContain('template=sign_link');
    expect(log).toContain(`bodyLen=${BODY.length}`);
    for (const leak of ['1234-5678', '01012345678', '홍길동', 'SECRETTOKEN', 'x.example']) expect(log).not.toContain(leak);
  });

  it('수신번호 형식 오류는 거부', async () => {
    const { s } = mk();
    expect(await s.send(msg({ to: '123' }))).toMatchObject({ ok: false, reason: 'invalid_recipient' });
  });

  it('광고: (광고)·수신거부 누락 거부, 야간 거부, 규칙을 지키면 통과', async () => {
    const { s, lines } = mk();
    const bad = await s.send(msg({ isAd: true, sendAt: '2026-11-23T12:00' }));
    expect(bad).toMatchObject({ ok: false, issues: ['missing_ad_prefix', 'missing_opt_out'] });
    const ad = applyMessageAdFormat('상품 안내', { plannerName: '김설계', plannerPhone: '01099998888' }, { optOutNumber: '0801234567' });
    expect(await s.send(msg({ body: ad, isAd: true, sendAt: '2026-11-23T22:00' }))).toMatchObject({ ok: false, reason: 'night_send' });
    expect(await s.send(msg({ body: ad, isAd: true, sendAt: '2026-11-23T12:00' }))).toMatchObject({ ok: true });
    expect(lines.join('\n')).not.toContain('상품 안내');
  });

  it('야간 경계: 21:00 거부, 07:59 거부, 08:00·20:59 통과', async () => {
    const { s } = mk();
    const ad = applyMessageAdFormat('안내', { plannerName: '김', plannerPhone: '01099998888' }, { optOutNumber: '0801234567' });
    const at = (sendAt: string) => s.send(msg({ body: ad, isAd: true, sendAt }));
    expect(await at('2026-11-23T21:00')).toMatchObject({ ok: false, reason: 'night_send' });
    expect(await at('2026-11-23T07:59')).toMatchObject({ ok: false, reason: 'night_send' });
    expect(await at('2026-11-23T08:00')).toMatchObject({ ok: true });
    expect(await at('2026-11-23T20:59')).toMatchObject({ ok: true });
  });

  it('templateId·sendAt 형식 오류는 거부, 잘못된 templateId 는 로그에 남지 않는다', async () => {
    const { s, lines } = mk();
    expect(await s.send(msg({ templateId: '홍길동 01012345678' }))).toMatchObject({ ok: false, reason: 'invalid_template_id' });
    expect(await s.send(msg({ templateId: 'a'.repeat(41) }))).toMatchObject({ ok: false, reason: 'invalid_template_id' });
    expect(await s.send(msg({ sendAt: '2026-11-23 12:00' }))).toMatchObject({ ok: false, reason: 'invalid_send_at' });
    expect(await s.send(msg({ sendAt: '2026-11-23T25:00' }))).toMatchObject({ ok: false, reason: 'invalid_send_at' });
    expect(lines.join('\n')).not.toContain('홍길동');
  });

  it('sendAt 이 없으면 현재 KST 로 야간 판정', async () => {
    const { s } = mk('2026-11-23T23:30:00+09:00');
    const ad = applyMessageAdFormat('안내', { plannerName: '김', plannerPhone: '01099998888' }, { optOutNumber: '0801234567' });
    expect(await s.send(msg({ body: ad, isAd: true }))).toMatchObject({ ok: false, reason: 'night_send' });
  });

  it('벤더 어댑터 없음: adapters/sms 에는 log.ts 뿐', async () => {
    const { readdirSync } = await import('node:fs');
    expect(readdirSync(new URL('../../src/adapters/sms', import.meta.url))).toEqual(['log.ts']);
  });
});
