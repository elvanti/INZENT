// 팝빌 팩스 REST 클라이언트(SDK 없이). 근거: developers.popbill.com api-reference/fax(인증·전송·전송내역 확인).
// shortcut: 서명 문자열의 forwardedIP 줄(X-LH-Forwarded '*')과 운영 토큰 경로(/POPBILL/Token)는 문서 예시에서 미루어 정했다,
//           테스트 키를 받으면 실제 응답으로 확인한다.
import { createHash, createHmac } from 'node:crypto';
import { FaxRejectedError, type FaxResult, type FaxVendor } from './vendor.js';

export interface PopbillConfig {
  linkId: string;
  /** base64 비밀 키 */
  secretKey: string;
  /** 팝빌 연동 회원 사업자번호(숫자 10자리) */
  corpNum: string;
  /** 팝빌에 등록한 발신번호 */
  senderNumber: string;
  test: boolean;
}

type Fetch = typeof fetch;
const API_VERSION = '2.0';
/** 팩스 결과 '조회 대상 없음' */
const NOT_FOUND = -16000011;
/** 팝빌 result: 성공(100), 과금됐으나 수신 확인 불가(506 수화기 들음, 517 음성 감지) */
const DELIVERED = new Set([100, 506, 517]);

export const popbillDigits = (s: string) => s.replace(/[^0-9]/g, '');

export function popbillFaxVendor(cfg: PopbillConfig, doFetch: Fetch = fetch, now: () => number = Date.now): FaxVendor {
  const serviceId = cfg.test ? 'POPBILL_TEST' : 'POPBILL';
  const api = cfg.test ? 'https://popbill-test.linkhub.co.kr' : 'https://popbill.linkhub.co.kr';
  let token: { value: string; until: number } | null = null;

  async function fail(res: Response): Promise<never> {
    let code = 0;
    let message = `HTTP ${res.status}`;
    try {
      const b = (await res.json()) as { code?: number; message?: string };
      if (typeof b.code === 'number') code = b.code;
      if (typeof b.message === 'string') message = b.message;
    } catch {
      /* 본문 없음 */
    }
    // 4xx + 팝빌 오류 코드 = 거절(받지 않음). 5xx·코드 없음은 결과를 모르는 실패
    if (res.status < 500 && code < 0) throw new FaxRejectedError(code, message);
    throw new Error(`popbill ${res.status}${code ? ` ${code}` : ''}`);
  }

  async function bearer(): Promise<string> {
    if (token && token.until - 60_000 > now()) return token.value;
    const uri = `/${serviceId}/Token`;
    const body = JSON.stringify({ access_id: popbillDigits(cfg.corpNum), scope: ['member', '160'] });
    const date = new Date(now()).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const digest = createHash('sha256').update(body).digest('base64');
    const target = ['POST', digest, date, '*', API_VERSION, uri].join('\n');
    const sig = createHmac('sha256', Buffer.from(cfg.secretKey, 'base64')).update(target).digest('base64');
    const res = await doFetch(`https://auth.linkhub.co.kr${uri}`, {
      method: 'POST',
      headers: {
        Authorization: `LINKHUB ${cfg.linkId} ${sig}`,
        'Content-Type': 'application/json',
        'X-LH-Date': date,
        'X-LH-Version': API_VERSION,
        'X-LH-Forwarded': '*',
      },
      body,
    });
    if (!res.ok) await fail(res);
    const t = (await res.json()) as { session_token: string; expiration: string };
    token = { value: t.session_token, until: Date.parse(t.expiration) };
    return token.value;
  }

  return {
    async send({ pdf, fileName, receiver, requestNo }) {
      const form = new FormData();
      form.append(
        'form',
        JSON.stringify({
          snd: popbillDigits(cfg.senderNumber),
          rcvs: [{ rcv: popbillDigits(receiver) }],
          fCnt: 1,
          requestNum: requestNo,
        }),
      );
      form.append('file', new Blob([pdf.slice()], { type: 'application/pdf' }), fileName);
      const res = await doFetch(`${api}/FAX`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await bearer()}` },
        body: form,
      });
      if (!res.ok) await fail(res);
      const b = (await res.json()) as { receiptNum: string };
      return { receiptNo: b.receiptNum };
    },

    async result(requestNo) {
      const res = await doFetch(`${api}/FAX/Get/${encodeURIComponent(requestNo)}`, {
        headers: { Authorization: `Bearer ${await bearer()}` },
      });
      if (!res.ok) {
        try {
          return await fail(res);
        } catch (e) {
          if (e instanceof FaxRejectedError && e.code === NOT_FOUND) return null;
          throw e;
        }
      }
      const rows = (await res.json()) as {
        state: number;
        result: number | null;
        receiptNum: string;
        chargePageCnt?: number;
      }[];
      const r = rows[0];
      if (!r) return null;
      return mapResult(r);
    },
  };
}

/** 비밀 값 이름(`<이름>_FILE` 로도 받는다) */
export const POPBILL_SECRET_KEYS = ['POPBILL_SECRET_KEY'] as const;

/**
 * 환경 변수에서 팝빌 설정. 하나도 없으면 null(팩스 자동 전송 꺼짐), 일부만 있으면 오류 목록.
 * POPBILL_LINK_ID·POPBILL_SECRET_KEY·POPBILL_CORP_NUM·POPBILL_SENDER_NUMBER, POPBILL_TEST(기본 true — 운영은 'false' 를 명시)
 */
const POPBILL_KEYS = ['POPBILL_LINK_ID', 'POPBILL_SECRET_KEY', 'POPBILL_CORP_NUM', 'POPBILL_SENDER_NUMBER'] as const;
type PopbillEnv = Readonly<Partial<Record<(typeof POPBILL_KEYS)[number] | 'POPBILL_TEST', string>>>;

export function popbillConfigFromEnv(env: PopbillEnv): { config: PopbillConfig | null; issues: string[] } {
  const keys = POPBILL_KEYS;
  const missing = keys.filter((k) => !env[k]);
  if (missing.length === keys.length) return { config: null, issues: [] };
  if (missing.length)
    return { config: null, issues: missing.map((k) => `${k}: 팝빌 설정의 나머지 값이 있는데 비어 있다`) };
  const issues: string[] = [];
  if (!/^\d{10}$/.test(popbillDigits(env.POPBILL_CORP_NUM!))) issues.push('POPBILL_CORP_NUM: 사업자번호 10자리');
  if (!/^\d{8,12}$/.test(popbillDigits(env.POPBILL_SENDER_NUMBER!)))
    issues.push('POPBILL_SENDER_NUMBER: 전화번호 형식');
  if (!['true', 'false', undefined].includes(env.POPBILL_TEST)) issues.push("POPBILL_TEST: 'true' 또는 'false'");
  if (issues.length) return { config: null, issues };
  return {
    config: {
      linkId: env.POPBILL_LINK_ID!,
      secretKey: env.POPBILL_SECRET_KEY!,
      corpNum: env.POPBILL_CORP_NUM!,
      senderNumber: env.POPBILL_SENDER_NUMBER!,
      test: env.POPBILL_TEST !== 'false',
    },
    issues: [],
  };
}

/** 팝빌 state(0 접수·1 변환중·2 전송중·3 완료·4 취소) + result → 우리 상태 */
export function mapResult(r: {
  state: number;
  result: number | null;
  receiptNum: string;
  chargePageCnt?: number;
}): FaxResult {
  const base = { receiptNo: r.receiptNum, chargedPages: r.chargePageCnt ?? 0 };
  if (r.state === 3)
    return { ...base, state: DELIVERED.has(r.result ?? 0) ? 'delivered' : 'failed', resultCode: r.result ?? null };
  if (r.state === 4) return { ...base, state: 'failed', resultCode: r.result ?? null };
  return { ...base, state: 'pending', resultCode: null };
}
