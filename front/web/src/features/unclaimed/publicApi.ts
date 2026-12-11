// 고객 공개 미청구 조회 API(로그인 없음, sign/api.ts 와 같은 모양). 토큰은 본문으로만 보낸다(경로·쿼리에 두지 않아 로그에 안 남음).
import { ApiError } from '../../platform/api/client';
import { uuidV7, type DataKeyBundle, type RecipientKey } from '../../platform/keystore';
import type { ConsentType } from '@inzent/shared';
import type { CodefApi, CodefResult } from './model/customerFlow';

const base = `${import.meta.env.VITE_API_BASE_URL ?? ''}/v1/public/unclaimed`;
async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${base}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) throw new ApiError(res.status, json);
  return json as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isNetwork = (e: unknown) => e instanceof TypeError; // fetch 가 응답 없이 실패(연결 끊김 등)
/** 서버 CODEF 대기 한도(300초) + 여유. 넘으면 기다림을 그만둔다 */
const RELAY_GIVE_UP_MS = 330_000;
const POLL_MS = [300, 1000, 2000];

/**
 * CODEF 중계(서버 0060): 요청 번호를 만들어 접수하고(바로 돌아온다) 결과가 나올 때까지 묻는다.
 * 같은 번호로 다시 보내도 서버가 CODEF 를 다시 부르지 않으므로, 접수가 네트워크 오류로 끊기면 같은 번호로 다시 보낸다.
 */
async function relayCodef(token: string, path: string, input: Record<string, unknown>): Promise<CodefResult> {
  const requestId = uuidV7();
  for (let i = 0; ; i++) {
    try {
      await post<{ requestId: string; status: string }>(path, { token, requestId, input });
      break;
    } catch (e) {
      if (!isNetwork(e) || i >= 2) throw e;
      await sleep(1000);
    }
  }
  const until = Date.now() + RELAY_GIVE_UP_MS;
  for (let i = 0; ; i++) {
    await sleep(POLL_MS[Math.min(i, POLL_MS.length - 1)]!);
    try {
      const r = await post<{ status: 'running' } | { status: 'done'; result: CodefResult }>('relay-result', {
        token,
        requestId,
      });
      if (r.status === 'done') return r.result;
    } catch (e) {
      if (!isNetwork(e)) throw e;
    }
    if (Date.now() > until) throw new ApiError(502, null);
  }
}

export interface OpenResult {
  status: string;
  customerName: string;
  expiresAt: string;
  remainingAttempts: number;
  verified: boolean;
  codefPublicKey: string | null;
}
export interface ConsentDocumentsResult {
  /** 이 고객에게 5종 모두 유효한 동의가 이미 있다(다시 묻지 않는다) */
  consented: boolean;
  documents: { id: string; consentType: ConsentType; version: string; body: string }[];
}
export const unclaimedPublicApi = {
  open: (token: string) => post<OpenResult>('open', { token }),
  verify: (token: string, birthDate: string) =>
    post<{ ok: boolean; status: string; remainingAttempts: number }>('verify', { token, birthDate }),
  codef: (token: string, api: CodefApi, twoWay: boolean, input: Record<string, unknown>) =>
    relayCodef(token, `${api}${twoWay ? '/2way' : ''}`, input),
  consentDocuments: (token: string) => post<ConsentDocumentsResult>('consent-documents', { token }),
  consent: (token: string, documentIds: string[]) => post<null>('consent', { token, documentIds }),
  keys: (token: string) => post<{ tenantId: string; generation: number; keys: RecipientKey[] }>('keys', { token }),
  submit: (token: string, dataKey: DataKeyBundle, file: { cipher: string; sizeBytes: number; sha256Cipher: string }) =>
    post<{ status: 'submitted' }>('submit', { token, dataKey, file }),
};
