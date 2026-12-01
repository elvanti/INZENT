import { describe, expect, it } from 'vitest';
import {
  SIGNING_LINK_REASON_MESSAGES,
  normalizeSigningBirthDate,
  planSigningLinkResend,
  submitSigningLink,
  verifySigningSecondFactor,
} from '../src/signing-links/verify.js';
import { generateSigningToken as genTok, matchesSigningToken as matchTok } from '../src/index.js';
import type { SigningLink } from '../src/signing-links/types.js';
import {
  effectiveSigningLinkStatus,
  openSigningLink,
  planSigningLink,
  revokeSigningLink,
} from '../src/signing-links/lifecycle.js';
import { parseSigningTime, requireSigningNow } from '../src/signing-links/time.js';
import {
  generateSigningToken,
  hashSigningToken,
  isWellFormedSigningToken,
  matchesSigningToken,
} from '../src/signing-links/token.js';

describe('서명 링크 토큰', () => {
  it('토큰은 base64url 43자, 해시는 64자리 hex, 100개 모두 다름', async () => {
    const all = await Promise.all(Array.from({ length: 100 }, () => generateSigningToken()));
    for (const { token, tokenHash } of all) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(isWellFormedSigningToken(token)).toBe(true);
      expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(await hashSigningToken(token)).toBe(tokenHash);
    }
    expect(new Set(all.map((a) => a.token)).size).toBe(100);
  });
  it('sha256 알려진 값', async () => {
    expect(await hashSigningToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('matchesSigningToken: 맞는 토큰 true, 다른 토큰·형식 불량 false', async () => {
    const a = await generateSigningToken();
    const b = await generateSigningToken();
    expect(await matchesSigningToken(a.token, a.tokenHash)).toBe(true);
    expect(await matchesSigningToken(b.token, a.tokenHash)).toBe(false);
    expect(await matchesSigningToken('abc', await hashSigningToken('abc'))).toBe(false);
    expect(isWellFormedSigningToken(`${a.token}=`)).toBe(false);
  });
});

describe('서명 링크 시각', () => {
  it('오프셋 없으면 한국 시간, Z 표기와 같은 순간', () => {
    expect(parseSigningTime('2026-11-18T09:00')).toBe(parseSigningTime('2026-11-18T00:00Z'));
    expect(parseSigningTime('2026-11-18')).toBe(parseSigningTime('2026-11-17T15:00:00.000Z'));
  });
  it('없는 날짜·형식 불량은 NaN, now 불량은 RangeError', () => {
    expect(parseSigningTime('2026-02-30T10:00')).toBeNaN();
    expect(parseSigningTime('tomorrow')).toBeNaN();
    expect(parseSigningTime(null)).toBeNaN();
    expect(() => requireSigningNow('x')).toThrow(RangeError);
  });
});

const NOW = '2026-11-18T10:00';
const HASH = 'a'.repeat(64);
const base = {
  id: 'L1',
  claimId: 'CL1',
  roles: ['insured'],
  tokenHash: HASH,
  createdBy: 'u1',
  now: NOW,
  existing: [] as SigningLink[],
};
function made(over: Partial<Parameters<typeof planSigningLink>[0]> = {}): SigningLink {
  const r = planSigningLink({ ...base, ...over });
  if (!r.ok) throw new Error(r.reason);
  return r.link;
}
const reason = (r: { ok: boolean; reason?: string }) => (r.ok ? 'ok' : r.reason);

describe('planSigningLink', () => {
  it('정상 생성: 대기, 시도 0, 발송 1, 72시간 뒤 만료(UTC 표기)', () => {
    const l = made();
    expect(l).toMatchObject({
      id: 'L1',
      claimId: 'CL1',
      tokenHash: HASH,
      roles: ['insured'],
      secondFactor: 'birth_date',
      attempts: 0,
      maxAttempts: 5,
      status: 'pending',
      sentCount: 1,
      lastSentAt: NOW,
      recipientPhoneLast4: null,
      openedAt: null,
      submittedAt: null,
      createdAt: NOW,
    });
    expect(l.expiresAt).toBe('2026-11-21T01:00:00.000Z');
  });
  it('역할 검증: 없음·모르는 역할·중복', () => {
    expect(reason(planSigningLink({ ...base, roles: [] }))).toBe('no_roles');
    expect(reason(planSigningLink({ ...base, roles: ['boss'] }))).toBe('unknown_role');
    expect(reason(planSigningLink({ ...base, roles: ['insured', 'insured'] }))).toBe('duplicate_role');
  });
  it('휴대폰 확인을 켜면 뒷4자리 숫자 필수', () => {
    expect(reason(planSigningLink({ ...base, secondFactor: 'birth_date+phone_last4' }))).toBe('phone_required');
    expect(reason(planSigningLink({ ...base, secondFactor: 'birth_date+phone_last4', recipientPhoneLast4: '12a4' }))).toBe(
      'bad_phone',
    );
    expect(reason(planSigningLink({ ...base, secondFactor: 'birth_date+phone_last4', recipientPhoneLast4: '1234' }))).toBe('ok');
    expect(reason(planSigningLink({ ...base, recipientPhoneLast4: '123' }))).toBe('bad_phone');
  });
  it('같은 청구에 열린 링크가 있으면 거부, 시간 만료·잠김·다른 청구는 허용', () => {
    const open = made();
    expect(reason(planSigningLink({ ...base, id: 'L2', existing: [open] }))).toBe('open_link_exists');
    expect(reason(planSigningLink({ ...base, id: 'L2', existing: [{ ...open, status: 'opened' }] }))).toBe(
      'open_link_exists',
    );
    expect(reason(planSigningLink({ ...base, id: 'L2', existing: [{ ...open, status: 'locked' }] }))).toBe('ok');
    expect(reason(planSigningLink({ ...base, id: 'L2', existing: [{ ...open, claimId: 'CL9' }] }))).toBe('ok');
    expect(reason(planSigningLink({ ...base, id: 'L2', now: '2026-11-21T10:00', existing: [open] }))).toBe('ok');
  });
  it('정책으로 유효 시간·시도 횟수 변경', () => {
    const l = made({ policy: { ttlHours: 24, maxAttempts: 3 } });
    expect(l.expiresAt).toBe('2026-11-19T01:00:00.000Z');
    expect(l.maxAttempts).toBe(3);
  });
});

describe('effectiveSigningLinkStatus·열람·회수', () => {
  it('만료 시각과 같으면 expired', () => {
    const l = made();
    expect(effectiveSigningLinkStatus(l, '2026-11-21T09:59')).toBe('pending');
    expect(effectiveSigningLinkStatus(l, '2026-11-21T10:00')).toBe('expired');
    expect(effectiveSigningLinkStatus({ ...l, status: 'submitted' }, '2026-12-30T00:00')).toBe('submitted');
  });
  it('날짜를 읽을 수 없는 행은 invalid_row, 열람 거부', () => {
    const l = { ...made(), expiresAt: 'later' };
    expect(effectiveSigningLinkStatus(l, NOW)).toBe('invalid_row');
    expect(reason(openSigningLink(l, NOW))).toBe('invalid_row');
  });
  it('대기 → 열람(openedAt), 다시 열어도 처음 열람 시각 유지', () => {
    const r = openSigningLink(made(), '2026-11-18T11:00');
    expect(r.ok && r.link.status).toBe('opened');
    expect(r.ok && r.link.openedAt).toBe('2026-11-18T11:00');
    const again = r.ok ? openSigningLink(r.link, '2026-11-18T12:00') : r;
    expect(again.ok && again.link.openedAt).toBe('2026-11-18T11:00');
  });
  it('만료·회수·잠김·제출된 링크는 열람 거부(사유 = 상태)', () => {
    const l = made();
    expect(reason(openSigningLink(l, '2026-11-22T00:00'))).toBe('expired');
    for (const s of ['revoked', 'locked', 'submitted'] as const) {
      expect(reason(openSigningLink({ ...l, status: s }, NOW))).toBe(s);
    }
  });
  it('회수: 대기·열람만, 회수 후 열람 거부', () => {
    const r = revokeSigningLink(made(), NOW);
    expect(r.ok && r.link.status).toBe('revoked');
    expect(reason(openSigningLink(r.ok ? r.link : made(), NOW))).toBe('revoked');
    expect(reason(revokeSigningLink({ ...made(), status: 'submitted' }, NOW))).toBe('submitted');
    expect(reason(revokeSigningLink(made(), '2026-11-22T00:00'))).toBe('expired');
  });
  it('now를 읽을 수 없으면 RangeError', () => {
    expect(() => openSigningLink(made(), 'x')).toThrow(RangeError);
    expect(() => planSigningLink({ ...base, now: 'x' })).toThrow(RangeError);
  });
});

const opened = (over: Partial<Parameters<typeof planSigningLink>[0]> = {}) => {
  const r = openSigningLink(made(over), NOW);
  if (!r.ok) throw new Error(r.reason);
  return r.link;
};
const BIRTH = { birthDate: '1985-03-07' };

describe('normalizeSigningBirthDate', () => {
  it('6자리·8자리·구분자 모두 YYMMDD로', () => {
    for (const v of ['850307', '19850307', '1985-03-07', '1985.03.07', '85 03 07', ' 850307 ']) {
      expect(normalizeSigningBirthDate(v)).toBe('850307');
    }
  });
  it('형식·범위 불량은 null', () => {
    for (const v of ['', '8503', '851307', '850332', '19850230', 'abcdef', '1985-3-7x']) {
      expect(normalizeSigningBirthDate(v)).toBeNull();
    }
    expect(normalizeSigningBirthDate('000229')).toBe('000229');
  });
});

describe('verifySigningSecondFactor', () => {
  it('맞으면 ok, 시도 수 그대로', () => {
    const r = verifySigningSecondFactor(opened(), { birthDate: '850307' }, BIRTH, NOW);
    expect(r.ok).toBe(true);
    expect(r.link.attempts).toBe(0);
  });
  it('틀리면 시도 +1, 남은 횟수', () => {
    const r = verifySigningSecondFactor(opened(), { birthDate: '850308' }, BIRTH, NOW);
    expect(r).toMatchObject({ ok: false, reason: 'mismatch', remaining: 4 });
    expect(r.link.attempts).toBe(1);
  });
  it('5번째 실패에 영구 잠김, 잠긴 뒤에는 맞아도 거부·시도 불변', () => {
    let link = opened();
    for (let i = 0; i < 5; i++) link = verifySigningSecondFactor(link, { birthDate: '000101' }, BIRTH, NOW).link;
    expect(link.status).toBe('locked');
    expect(link.attempts).toBe(5);
    const after = verifySigningSecondFactor(link, { birthDate: '850307' }, BIRTH, NOW);
    expect(after).toMatchObject({ ok: false, reason: 'locked', remaining: 0 });
    expect(after.link.attempts).toBe(5);
  });
  it('형식이 틀린 입력은 시도로 세지 않음(malformed)', () => {
    const r = verifySigningSecondFactor(opened(), { birthDate: '85-3-7' }, BIRTH, NOW);
    expect(r).toMatchObject({ ok: false, reason: 'malformed', remaining: 5 });
    expect(r.link.attempts).toBe(0);
  });
  it('만료·회수·열지 않은 링크는 거부, 시도 불변', () => {
    expect(verifySigningSecondFactor(opened(), { birthDate: '850307' }, BIRTH, '2026-11-21T10:00')).toMatchObject({
      ok: false,
      reason: 'expired',
    });
    expect(verifySigningSecondFactor({ ...opened(), status: 'revoked' }, { birthDate: '850308' }, BIRTH, NOW).link.attempts).toBe(0);
    expect(verifySigningSecondFactor(made(), { birthDate: '850307' }, BIRTH, NOW)).toMatchObject({ ok: false, reason: 'not_opened' });
  });
  it('기대값을 읽을 수 없으면 invalid_row, 시도 불변', () => {
    const r = verifySigningSecondFactor(opened(), { birthDate: '850307' }, { birthDate: '???' }, NOW);
    expect(r).toMatchObject({ ok: false, reason: 'invalid_row' });
    expect(r.link.attempts).toBe(0);
  });
  it('휴대폰 병행 모드: 둘 다 맞아야 통과, 하나만 틀려도 시도 +1', () => {
    const l = opened({ secondFactor: 'birth_date+phone_last4', recipientPhoneLast4: '5678' });
    const exp = { birthDate: '1985-03-07', phoneLast4: '5678' };
    expect(verifySigningSecondFactor(l, { birthDate: '850307', phoneLast4: '5678' }, exp, NOW).ok).toBe(true);
    const bad = verifySigningSecondFactor(l, { birthDate: '850307', phoneLast4: '1111' }, exp, NOW);
    expect(bad).toMatchObject({ ok: false, reason: 'mismatch' });
    expect(bad.link.attempts).toBe(1);
    expect(verifySigningSecondFactor(l, { birthDate: '850307' }, exp, NOW)).toMatchObject({ reason: 'malformed' });
  });
});

describe('submitSigningLink', () => {
  it('열람 + 확인 완료면 제출, 제출 시각 기록', () => {
    const r = submitSigningLink(opened(), '2026-11-18T10:30', { verified: true, verifiedTokenHash: HASH });
    expect(r.ok && r.link.status).toBe('submitted');
    expect(r.ok && r.link.submittedAt).toBe('2026-11-18T10:30');
  });
  it('확인 안 됨·열지 않음·만료·이미 제출은 거부', () => {
    expect(reason(submitSigningLink(opened(), NOW, { verified: false, verifiedTokenHash: HASH }))).toBe('not_verified');
    expect(reason(submitSigningLink(made(), NOW, { verified: true, verifiedTokenHash: HASH }))).toBe('not_opened');
    expect(reason(submitSigningLink(opened(), '2026-11-21T10:00', { verified: true, verifiedTokenHash: HASH }))).toBe('expired');
    expect(reason(submitSigningLink({ ...opened(), status: 'submitted' }, NOW, { verified: true, verifiedTokenHash: HASH }))).toBe('submitted');
  });
});

describe('planSigningLinkResend', () => {
  it('새 토큰으로 교체, 만료 재설정, 발송 +1, 시도 유지, 옛 토큰은 불일치', async () => {
    const old = await genTok();
    const fresh = await genTok();
    const l = { ...opened({ tokenHash: old.tokenHash }), attempts: 2 };
    const r = planSigningLinkResend(l, '2026-11-19T10:00', fresh.tokenHash);
    if (!r.ok) throw new Error(r.reason);
    expect(r.link).toMatchObject({ tokenHash: fresh.tokenHash, sentCount: 2, attempts: 2, lastSentAt: '2026-11-19T10:00' });
    expect(r.link.expiresAt).toBe('2026-11-22T01:00:00.000Z');
    expect(await matchTok(old.token, r.link.tokenHash)).toBe(false);
    expect(await matchTok(fresh.token, r.link.tokenHash)).toBe(true);
  });
  it('60초 안 재발송 거부, 60초째 허용', () => {
    expect(reason(planSigningLinkResend(made(), '2026-11-18T10:00:59', HASH))).toBe('cooldown');
    expect(reason(planSigningLinkResend(made(), '2026-11-18T10:01', 'b'.repeat(64)))).toBe('ok');
  });
  it('발송 한도 5회', () => {
    expect(reason(planSigningLinkResend({ ...made(), sentCount: 5 }, '2026-11-18T12:00', HASH))).toBe('send_limit');
  });
  it('만료·잠김·회수·제출된 링크는 재발송 거부', () => {
    expect(reason(planSigningLinkResend(made(), '2026-11-21T10:00', HASH))).toBe('expired');
    for (const s of ['locked', 'revoked', 'submitted'] as const) {
      expect(reason(planSigningLinkResend({ ...made(), status: s }, '2026-11-18T12:00', HASH))).toBe(s);
    }
  });
});

describe('SIGNING_LINK_REASON_MESSAGES', () => {
  it('모든 사유에 한국어 안내가 있음', () => {
    const reasons = [
      'no_roles', 'unknown_role', 'duplicate_role', 'open_link_exists', 'phone_required', 'bad_phone', 'expired',
      'revoked', 'locked', 'submitted', 'invalid_row', 'not_opened', 'not_verified', 'send_limit', 'cooldown',
      'mismatch', 'malformed',
    ] as const;
    for (const r of reasons) expect(SIGNING_LINK_REASON_MESSAGES[r]).toMatch(/[가-힣]/);
    expect(Object.keys(SIGNING_LINK_REASON_MESSAGES)).toHaveLength(reasons.length);
  });
});

describe('리뷰 반영: 깨진 숫자·교체된 링크·알 수 없는 방식은 막는 쪽', () => {
  it('attempts·maxAttempts·sentCount가 정수가 아니면 invalid_row, 시도 불변', () => {
    for (const bad of [{ attempts: undefined }, { maxAttempts: undefined }, { attempts: -1 }, { maxAttempts: 0 }, { sentCount: Number.NaN }]) {
      const l = { ...opened(), ...bad } as SigningLink;
      expect(effectiveSigningLinkStatus(l, NOW)).toBe('invalid_row');
      const r = verifySigningSecondFactor(l, { birthDate: '850307' }, BIRTH, NOW);
      expect(r).toMatchObject({ ok: false, reason: 'invalid_row' });
      expect(r.link).toBe(l);
      expect(reason(planSigningLinkResend(l, '2026-11-18T12:00', HASH))).toBe('invalid_row');
    }
  });
  it('열람 상태라도 attempts가 이미 한도면 잠김으로 보고 맞아도 거부', () => {
    const l = { ...opened(), attempts: 5 };
    expect(effectiveSigningLinkStatus(l, NOW)).toBe('locked');
    expect(verifySigningSecondFactor(l, { birthDate: '850307' }, BIRTH, NOW)).toMatchObject({ ok: false, reason: 'locked' });
  });
  it('알 수 없는 2차 확인 방식은 invalid_row(생년월일만으로 통과 안 됨)', () => {
    const l = { ...opened(), secondFactor: 'phone' } as unknown as SigningLink;
    expect(verifySigningSecondFactor(l, { birthDate: '850307' }, BIRTH, NOW)).toMatchObject({ ok: false, reason: 'invalid_row' });
  });
  it('검증 결과에 조건부 저장용 previousAttempts', () => {
    const r = verifySigningSecondFactor({ ...opened(), attempts: 2 }, { birthDate: '850308' }, BIRTH, NOW);
    expect(r).toMatchObject({ previousAttempts: 2 });
    expect(r.link.attempts).toBe(3);
  });
  it('제출은 확인한 토큰 해시가 지금 행의 해시와 같아야 함(재발송 뒤 옛 세션 거부)', () => {
    const l = opened({ tokenHash: HASH });
    expect(reason(submitSigningLink(l, NOW, { verified: true, verifiedTokenHash: HASH }))).toBe('ok');
    const resent = planSigningLinkResend(l, '2026-11-18T11:00', 'b'.repeat(64));
    if (!resent.ok) throw new Error(resent.reason);
    expect(reason(submitSigningLink(resent.link, '2026-11-18T11:00', { verified: true, verifiedTokenHash: HASH }))).toBe(
      'not_verified',
    );
    expect(reason(submitSigningLink(l, NOW, { verified: true, verifiedTokenHash: HASH.toUpperCase() }))).toBe('ok');
  });
});
