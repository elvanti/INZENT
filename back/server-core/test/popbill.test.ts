import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FaxRejectedError, mapResult, popbillConfigFromEnv, popbillFaxVendor } from '../src/index.js';

// 팝빌 REST 클라이언트: 토큰 서명·재사용, 전송 형식, 결과 매핑, 설정 검사(가짜 fetch, 실제 호출 없음)
const SECRET = Buffer.from('test-secret-key').toString('base64');
const cfg = { linkId: 'LINK', secretKey: SECRET, corpNum: '123-45-67890', senderNumber: '02-1234-5678', test: true };
const NOW = Date.parse('2026-12-04T03:00:00Z');
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function fakeFetch(routes: Record<string, (init: RequestInit) => Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const key = `${init.method ?? 'GET'} ${url}`;
    const h = routes[key];
    if (!h) throw new Error(`unexpected ${key}`);
    return h(init);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const TOKEN = 'POST https://auth.linkhub.co.kr/POPBILL_TEST/Token';
const tokenOk = () => json(200, { session_token: 'tok', expiration: '2026-12-04T03:30:00Z' });

describe('popbillFaxVendor', () => {
  it('토큰: LINKHUB 서명(본문 SHA-256, base64 키 HMAC), 만료 전에는 다시 받지 않는다', async () => {
    const { f, calls } = fakeFetch({
      [TOKEN]: tokenOk,
      'GET https://popbill-test.linkhub.co.kr/FAX/Get/req-0001': () =>
        json(200, [{ state: 2, result: null, receiptNum: '026120403000000001' }]),
    });
    const v = popbillFaxVendor(cfg, f, () => NOW);
    await v.result('req-0001');
    await v.result('req-0001');
    expect(calls.filter((c) => c.url.includes('/Token'))).toHaveLength(1);
    const t = calls[0]!;
    const body = t.init.body as string;
    expect(JSON.parse(body)).toEqual({ access_id: '1234567890', scope: ['member', '160'] });
    const h = t.init.headers as Record<string, string>;
    expect(h['X-LH-Date']).toBe('2026-12-04T03:00:00Z');
    const target = ['POST', createHash('sha256').update(body).digest('base64'), h['X-LH-Date'], '*', '2.0', '/POPBILL_TEST/Token'].join('\n');
    const sig = createHmac('sha256', Buffer.from(SECRET, 'base64')).update(target).digest('base64');
    expect(h.Authorization).toBe(`LINKHUB LINK ${sig}`);
    expect((calls[1]!.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('전송: multipart form(JSON) + file, 번호는 숫자만, requestNum = 우리 멱등 키', async () => {
    const { f, calls } = fakeFetch({
      [TOKEN]: tokenOk,
      'POST https://popbill-test.linkhub.co.kr/FAX': () => json(200, { receiptNum: '026120403000000001' }),
    });
    const r = await popbillFaxVendor(cfg, f, () => NOW).send({
      pdf: new Uint8Array([37, 80, 68, 70]),
      fileName: 'claim.pdf',
      receiver: '02-987-6543',
      requestNo: 'req-0001',
    });
    expect(r).toEqual({ receiptNo: '026120403000000001' });
    const fd = calls[1]!.init.body as FormData;
    expect(JSON.parse(fd.get('form') as string)).toEqual({
      snd: '0212345678',
      rcvs: [{ rcv: '029876543' }],
      fCnt: 1,
      requestNum: 'req-0001',
    });
    expect((fd.get('file') as File).name).toBe('claim.pdf');
    expect((fd.get('file') as File).size).toBe(4);
  });

  it('4xx + 팝빌 오류 코드 = 거절, 5xx = 결과 모름(일반 오류), 조회 대상 없음 = null', async () => {
    const { f } = fakeFetch({
      [TOKEN]: tokenOk,
      'POST https://popbill-test.linkhub.co.kr/FAX': () => json(400, { code: -16010003, message: '파일이 입력되지 않았습니다.' }),
      'GET https://popbill-test.linkhub.co.kr/FAX/Get/none-0001': () => json(400, { code: -16000011, message: '없음' }),
      'GET https://popbill-test.linkhub.co.kr/FAX/Get/down-0001': () => new Response('', { status: 503 }),
    });
    const v = popbillFaxVendor(cfg, f, () => NOW);
    const send = v.send({ pdf: new Uint8Array(1), fileName: 'a.pdf', receiver: '0212345678', requestNo: 'x-000001' });
    await expect(send).rejects.toBeInstanceOf(FaxRejectedError);
    await expect(v.result('none-0001')).resolves.toBeNull();
    const down = v.result('down-0001');
    await expect(down).rejects.toThrow('popbill 503');
    await expect(down).rejects.not.toBeInstanceOf(FaxRejectedError);
  });
});

describe('mapResult', () => {
  it('완료(3)는 결과 코드로 성공·실패, 취소(4)는 실패, 나머지는 진행 중', () => {
    const m = (state: number, result: number | null) => mapResult({ state, result, receiptNum: 'r', chargePageCnt: 2 }).state;
    expect([m(0, null), m(1, null), m(2, null)]).toEqual(['pending', 'pending', 'pending']);
    expect([m(3, 100), m(3, 506), m(3, 517)]).toEqual(['delivered', 'delivered', 'delivered']);
    expect([m(3, 504), m(3, 503), m(4, null)]).toEqual(['failed', 'failed', 'failed']);
  });
});

describe('popbillConfigFromEnv', () => {
  const full = {
    POPBILL_LINK_ID: 'L',
    POPBILL_SECRET_KEY: SECRET,
    POPBILL_CORP_NUM: '123-45-67890',
    POPBILL_SENDER_NUMBER: '02-1234-5678',
  };
  it('없으면 꺼짐, 일부만 있으면 오류, 기본은 테스트 환경', () => {
    expect(popbillConfigFromEnv({})).toEqual({ config: null, issues: [] });
    expect(popbillConfigFromEnv({ POPBILL_LINK_ID: 'L' }).issues).toHaveLength(3);
    expect(popbillConfigFromEnv(full).config?.test).toBe(true);
    expect(popbillConfigFromEnv({ ...full, POPBILL_TEST: 'false' }).config?.test).toBe(false);
    expect(popbillConfigFromEnv({ ...full, POPBILL_CORP_NUM: '123' }).issues).toEqual(['POPBILL_CORP_NUM: 사업자번호 10자리']);
  });
});
