import { describe, expect, it } from 'vitest';
import {
  MESSAGE_LMS_MAX_BYTES,
  applyMessageAdFormat,
  buildMessageBatch,
  checkMessageAd,
  checkMessageImage,
  checkMessageReservation,
  classifyMessage,
  deferMessageOutOfNight,
  formatMessagePhone,
  isMessageNightTime,
  messageByteLength,
  messageHonorific,
  messageTokensIn,
  messageUnsafeChars,
  nextMessageRepeats,
  normalizeMessageMobile,
  renderMessage,
  type MessageRecipient,
  type MessageSender,
} from '../src/index.js';

const NOW = '2026-11-17T14:00';
const sender: MessageSender = { plannerName: '한설계', plannerPhone: '01055556666', senderName: '바른지사 한설계' };
const r = (p: Partial<MessageRecipient> & Pick<MessageRecipient, 'id'>): MessageRecipient => ({
  customerId: p.id,
  name: '김민준',
  phone: '010-2000-1001',
  adConsent: true,
  ...p,
});

describe('바이트·종류', () => {
  it('ASCII 1, 한글·기호 2, 줄바꿈 1(CRLF 도 1)', () => {
    expect(messageByteLength('abc 123')).toBe(7);
    expect(messageByteLength('안녕하세요')).toBe(10);
    expect(messageByteLength('가\r\n나')).toBe(5);
    expect(messageByteLength('※★')).toBe(4);
  });

  it('90바이트까지 SMS, 넘으면 LMS, 2000 넘으면 못 보냄', () => {
    expect(classifyMessage('가'.repeat(45)).kind).toBe('sms');
    expect(classifyMessage(`${'가'.repeat(45)}a`).kind).toBe('lms');
    const long = classifyMessage('가'.repeat(1001));
    expect([long.kind, long.issues]).toEqual([null, ['too_long']]);
    expect(classifyMessage('가'.repeat(1000)).bytes).toBe(MESSAGE_LMS_MAX_BYTES);
  });

  it('제목이 있으면 LMS, 그림이 있으면 MMS, 제목 40바이트 넘으면 경고', () => {
    expect(classifyMessage('짧음', { title: '안내' }).kind).toBe('lms');
    expect(classifyMessage('짧음', { hasImage: true }).kind).toBe('mms');
    expect(classifyMessage('짧음', { title: '가'.repeat(21) }).issues).toEqual(['title_too_long']);
  });

  it('이모지 등 보낼 수 없는 글자, 빈 본문', () => {
    expect(messageUnsafeChars('생일 축하해요🎂🎉🎂 ♥ ㅎㅎ ①')).toEqual(['🎂', '🎉']);
    expect(classifyMessage('축하🎂').issues).toEqual(['unsafe_chars']);
    expect(classifyMessage('  \n ').issues).toEqual(['empty']);
  });

  it('MMS 그림: JPG·300KB·1500×1440', () => {
    expect(checkMessageImage({ type: 'image/jpeg', size: 300 * 1024, width: 1500, height: 1440 })).toEqual([]);
    expect(checkMessageImage({ type: 'image/png', size: 300 * 1024 + 1, width: 1501, height: 100 })).toEqual([
      'not_jpeg',
      'too_large_file',
      'too_large_size',
    ]);
  });
});

describe('문구 치환', () => {
  it('자리표시 목록', () => {
    expect(messageTokensIn('{호칭} {이름} {호칭} {만기일}')).toEqual(['호칭', '이름', '만기일']);
  });

  it('호칭: 지정 > 이름+님 > 고객님', () => {
    expect(messageHonorific({ name: '김민준', honorific: '어머님' })).toBe('어머님');
    expect(messageHonorific({ name: '김민준' })).toBe('김민준님');
    expect(messageHonorific({ name: ' ' })).toBe('고객님');
  });

  it('전화번호 꼴', () => {
    expect(formatMessagePhone('01055556666')).toBe('010-5555-6666');
    expect(formatMessagePhone('0212345678')).toBe('02-1234-5678');
    expect(formatMessagePhone('0801234567')).toBe('080-123-4567');
  });

  it('존대/반말, 추가 값, 서명·링크, 못 채운 자리표시는 남기고 알림', () => {
    const t = {
      polite: '{호칭}, 생일 축하드립니다. {만기일}에 {보험사} 만기가 있어요. - {설계사} {연락처}',
      casual: '{이름}아 생일 축하해! {없는값}',
      signature: '바른지사 한설계드림 1234567890 넘치는 글자',
      link: 'https://example.test/w/1',
    };
    const polite = renderMessage(t, r({ id: 'a', fields: { 만기일: '12월 5일', 보험사: '삼성' } }), sender);
    expect(polite.speech).toBe('polite');
    expect(polite.body).toBe(
      '김민준님, 생일 축하드립니다. 12월 5일에 삼성 만기가 있어요. - 한설계 010-5555-6666\n\n바른지사 한설계드림 123456789\nhttps://example.test/w/1',
    );
    expect(polite.missing).toEqual([]);
    const casual = renderMessage(t, r({ id: 'b', speech: 'casual' }), sender);
    expect(casual.body.startsWith('김민준아 생일 축하해! {없는값}')).toBe(true);
    expect(casual.missing).toEqual(['없는값']);
    expect(renderMessage({ polite: '{호칭} 안녕하세요' }, r({ id: 'c', speech: 'casual' }), sender).speech).toBe('polite');
    expect(renderMessage({ polite: '{만기일}' }, r({ id: 'd' }), sender).missing).toEqual(['만기일']);
  });
});

describe('광고 규칙', () => {
  it('광고 형식 감싸기(두 번 감싸지 않음)', () => {
    const once = applyMessageAdFormat('신상품 안내드립니다.', sender, { optOutNumber: '0801234567' });
    expect(once).toBe('(광고)바른지사 한설계\n신상품 안내드립니다.\n\n문의 010-5555-6666\n무료수신거부 080-123-4567');
    expect(applyMessageAdFormat(once, sender, { optOutNumber: '0801234567' })).toBe(once);
  });

  it('광고 점검: 표기·수신거부·야간', () => {
    expect(checkMessageAd('안내', { isAd: false, sendAt: '2026-11-17T22:00' })).toEqual([]);
    expect(checkMessageAd('안내', { isAd: true, sendAt: '2026-11-17T22:00' })).toEqual(['missing_ad_prefix', 'missing_opt_out', 'night_send']);
    expect(checkMessageAd('(광고)A\n안내\n무료 수신거부 080', { isAd: true, sendAt: '2026-11-17T08:00' })).toEqual([]);
  });

  it('야간 경계: 21:00 야간, 08:00 낮, 미루기', () => {
    expect([isMessageNightTime('2026-11-17T20:59'), isMessageNightTime('2026-11-17T21:00'), isMessageNightTime('2026-11-17T07:59'), isMessageNightTime('2026-11-17T08:00')]).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(deferMessageOutOfNight('2026-11-17T22:30')).toBe('2026-11-18T08:00');
    expect(deferMessageOutOfNight('2026-12-31T23:00')).toBe('2027-01-01T08:00');
    expect(deferMessageOutOfNight('2026-11-17T06:00')).toBe('2026-11-17T08:00');
    expect(deferMessageOutOfNight('2026-11-17T09:00')).toBe('2026-11-17T09:00');
  });
});

describe('예약·정기', () => {
  it('1회 예약: 5분 단위, 10분 뒤 이후, 1년 안', () => {
    expect(checkMessageReservation({ kind: 'now' }, NOW)).toEqual([]);
    expect(checkMessageReservation({ kind: 'once', at: '2026-11-17T14:10' }, NOW)).toEqual([]);
    expect(checkMessageReservation({ kind: 'once', at: '2026-11-17T14:05' }, NOW)).toEqual(['too_soon']);
    expect(checkMessageReservation({ kind: 'once', at: '2026-11-18T09:07' }, NOW)).toEqual(['minute_step']);
    expect(checkMessageReservation({ kind: 'once', at: '2027-11-18T09:00' }, NOW)).toEqual(['too_far']);
    expect(checkMessageReservation({ kind: 'once', at: '2026-11-31T09:00' }, NOW)).toEqual(['invalid_time']);
  });

  it('정기: 다음 회차, 말일 처리, 지난 회차 건너뜀', () => {
    expect(nextMessageRepeats({ everyMonths: 1, day: 31, time: '09:00', startAt: '2026-11-01T00:00' }, NOW, 4)).toEqual([
      '2026-11-30T09:00',
      '2026-12-31T09:00',
      '2027-01-31T09:00',
      '2027-02-28T09:00',
    ]);
    expect(nextMessageRepeats({ everyMonths: 3, day: 10, time: '10:30', startAt: '2026-11-01T00:00' }, NOW, 3)).toEqual([
      '2027-02-10T10:30',
      '2027-05-10T10:30',
      '2027-08-10T10:30',
    ]);
    expect(nextMessageRepeats({ everyMonths: 6, day: 29, time: '08:00', startAt: '2027-08-01T00:00' }, NOW, 2)).toEqual([
      '2027-08-29T08:00',
      '2028-02-29T08:00',
    ]);
  });

  it('정기 점검', () => {
    expect(checkMessageReservation({ kind: 'repeat', everyMonths: 2, day: 20, time: '09:00', startAt: '2026-11-17T14:00' }, NOW)).toEqual([]);
    expect(checkMessageReservation({ kind: 'repeat', everyMonths: 4 as 1, day: 0, time: '25:00', startAt: NOW }, NOW)).toEqual([
      'invalid_repeat',
      'invalid_day',
      'invalid_time',
    ]);
    expect(checkMessageReservation({ kind: 'repeat', everyMonths: 1, day: 17, time: '14:03', startAt: NOW }, NOW)).toEqual(['minute_step', 'too_soon']);
  });
});

describe('보낼 묶음', () => {
  it('휴대폰 번호만', () => {
    expect(normalizeMessageMobile('010-2000-1001')).toBe('01020001001');
    expect(normalizeMessageMobile('011-234-5678')).toBe('0112345678');
    expect(normalizeMessageMobile('02-123-4567')).toBeNull();
    expect(normalizeMessageMobile('010-123-4567')).toBeNull();
  });

  const people = [
    r({ id: '1', name: '김민준', phone: '010-2000-1001', nightAdConsent: true }),
    r({ id: '2', name: '이서연', phone: '01020002002', speech: 'casual' }),
    r({ id: '3', name: '중복', phone: '010 2000 1001' }),
    r({ id: '4', name: '거부', phone: '01020004004', optedOut: true }),
    r({ id: '5', name: '동의없음', phone: '01020005005', adConsent: false }),
    r({ id: '6', name: '유선', phone: '02-555-1234' }),
  ];
  const t = { polite: '{호칭}, 생일 축하드립니다.', casual: '{이름}아 생일 축하해!' };

  it('일반 문자: 중복·수신거부·번호 거르기, 광고 동의는 보지 않음', () => {
    const b = buildMessageBatch(t, people, sender, { isAd: false, sendAt: NOW });
    expect(b.items.map((i) => [i.recipient.id, i.speech, i.text])).toEqual([
      ['1', 'polite', '김민준님, 생일 축하드립니다.'],
      ['2', 'casual', '이서연아 생일 축하해!'],
      ['5', 'polite', '동의없음님, 생일 축하드립니다.'],
    ]);
    expect(b.skipped.map((s) => [s.recipient.id, s.reason])).toEqual([
      ['3', 'duplicate'],
      ['4', 'opted_out'],
      ['6', 'invalid_phone'],
    ]);
    expect(b.counts).toEqual({ sms: 3, lms: 0, mms: 0, error: 0 });
    expect(b.adIssues).toEqual([]);
  });

  it('광고 문자: 동의 없는 사람 빼고, 광고 형식 붙여 길이 재기(존대는 LMS 로 바뀌고 반말은 89바이트라 SMS)', () => {
    const b = buildMessageBatch(t, people, sender, { isAd: true, sendAt: NOW, optOutNumber: '0801234567' });
    expect(b.items.map((i) => i.recipient.id)).toEqual(['1', '2']);
    expect(b.skipped.find((s) => s.recipient.id === '5')?.reason).toBe('no_ad_consent');
    expect(b.items[0]!.text.startsWith('(광고)바른지사 한설계\n')).toBe(true);
    expect(b.items.map((i) => [i.classification.kind, i.classification.bytes])).toEqual([
      ['lms', 96],
      ['sms', 89],
    ]);
    expect(b.adIssues).toEqual([]);
  });

  it('야간 광고: 야간 동의한 사람만, 수신거부 번호 없으면 경고', () => {
    const b = buildMessageBatch(t, people, sender, { isAd: true, sendAt: '2026-11-17T22:00' });
    expect(b.items.map((i) => i.recipient.id)).toEqual(['1']);
    expect(b.skipped.find((s) => s.recipient.id === '2')?.reason).toBe('night_no_consent');
    expect(b.adIssues).toEqual(['missing_ad_prefix', 'missing_opt_out']);
  });

  it('그림·너무 긴 문자·못 채운 자리표시 건수', () => {
    expect(buildMessageBatch(t, people.slice(0, 1), sender, { isAd: false, sendAt: NOW, hasImage: true }).counts.mms).toBe(1);
    const long = buildMessageBatch({ polite: '가'.repeat(1001) }, people.slice(0, 2), sender, { isAd: false, sendAt: NOW });
    expect(long.counts.error).toBe(2);
    expect(buildMessageBatch({ polite: '{만기일} 안내' }, people.slice(0, 2), sender, { isAd: false, sendAt: NOW }).missingCount).toBe(2);
  });
});
