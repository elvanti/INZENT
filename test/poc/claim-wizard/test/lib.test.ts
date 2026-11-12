import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from '../src/lib/csv';
import { isImageDataUrl } from '../src/lib/dataUrl';
import { localDateString } from '../src/lib/date';
import { safeFileName } from '../src/lib/download';
import { canonicalJson, sensitiveFingerprint } from '../src/lib/fingerprint';
import { ageOn, birthDateFromRrn, isMinorOn, maskRrn } from '../src/lib/rrn';

describe('csv', () => {
  it('쉼표·따옴표·줄바꿈이 든 칸을 그대로 되돌린다', () => {
    const rows = [
      ['name', 'note'],
      ['에이스손해보험 (Chubb)', '팩스, "즉시" 발송\n둘째 줄'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it('수식으로 읽힐 칸은 내보낼 때 막고 읽을 때 되돌린다', () => {
    const csv = toCsv([['=HYPERLINK("http://x")', '+82-2-000-0000', '-1', '@a', '보험사']]);
    expect(csv.startsWith(`"'=HYPERLINK`)).toBe(true);
    expect(parseCsv(csv)).toEqual([['=HYPERLINK("http://x")', '+82-2-000-0000', '-1', '@a', '보험사']]);
  });

  it('BOM·CRLF·빈 줄을 견딘다', () => {
    expect(parseCsv('\uFEFFa,b\r\n\r\n1, 2 \r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('주민등록번호', () => {
  it('뒷자리 첫 숫자로 세기를 정한다', () => {
    expect(birthDateFromRrn('900815-1234567')).toEqual({ year: 1990, month: 8, day: 15 });
    expect(birthDateFromRrn('1503103234567')).toEqual({ year: 2015, month: 3, day: 10 });
    expect(birthDateFromRrn('990230-1234567')).toBeNull();
    expect(birthDateFromRrn('abc')).toBeNull();
  });

  it('만 19세 미만이면 미성년', () => {
    const birth = { year: 2007, month: 11, day: 12 };
    expect(ageOn(birth, new Date(2026, 10, 11))).toBe(18);
    expect(ageOn(birth, new Date(2026, 10, 12))).toBe(19);
    expect(isMinorOn('071112-3234567', new Date(2026, 10, 11))).toBe(true);
    expect(isMinorOn('071112-3234567', new Date(2026, 10, 12))).toBe(false);
    expect(isMinorOn('형식이 아님', new Date())).toBe(false);
  });

  it('화면에는 뒷자리를 가린다', () => {
    expect(maskRrn('900815-1234567')).toBe('900815-1******');
    expect(maskRrn('9008151234567')).toBe('900815-1******');
  });
});

describe('그 밖의 도우미', () => {
  it('날짜는 기기 현지 시각 기준', () => {
    // 한국 시간 새벽 3시는 UTC 로 전날이다. toISOString 을 쓰면 하루가 밀린다.
    expect(localDateString(new Date(2026, 10, 12, 3, 0, 0))).toBe('2026-11-12');
  });

  it('이미지 data URL 만 통과', () => {
    expect(isImageDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isImageDataUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(isImageDataUrl('data:image/png;base64,AAAA" onerror="alert(1)')).toBe(false);
    expect(isImageDataUrl('javascript:alert(1)')).toBe(false);
    expect(isImageDataUrl(undefined)).toBe(false);
  });

  it('파일 이름에 쓸 수 없는 문자를 바꾼다', () => {
    expect(safeFileName('에이스손해보험 (Chubb)/청구서:1')).toBe('에이스손해보험_(Chubb)_청구서_1');
    expect(safeFileName(String.raw`a\b|c?.html`)).toBe('a_b_c_.html');
  });

  it('지문은 키 순서와 무관하고 값이 바뀌면 달라진다', async () => {
    expect(canonicalJson({ b: 1, a: [true, null, { d: 1, c: 2 }] })).toBe('{"a":[true,null,{"c":2,"d":1}],"b":1}');
    const one = await sensitiveFingerprint({ detail: '슬개골 탈구 2기', account: '110-222' });
    const same = await sensitiveFingerprint({ account: '110-222', detail: '슬개골 탈구 2기' });
    const other = await sensitiveFingerprint({ detail: '슬개골 탈구 3기', account: '110-222' });
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(same).toBe(one);
    expect(other).not.toBe(one);
  });
});
