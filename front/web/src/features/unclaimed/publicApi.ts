// 고객 공개 미청구 조회 API(로그인 없음, sign/api.ts 와 같은 모양). 토큰은 본문으로만 보낸다(경로·쿼리에 두지 않아 로그에 안 남음).
import { ApiError } from '../../platform/api/client';
import type { DataKeyBundle, RecipientKey } from '../../platform/keystore';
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

export interface OpenResult {
  status: string;
  customerName: string;
  expiresAt: string;
  remainingAttempts: number;
  verified: boolean;
  codefPublicKey: string | null;
}
export const unclaimedPublicApi = {
  open: (token: string) => post<OpenResult>('open', { token }),
  verify: (token: string, birthDate: string) =>
    post<{ ok: boolean; status: string; remainingAttempts: number }>('verify', { token, birthDate }),
  codef: (token: string, api: CodefApi, twoWay: boolean, input: Record<string, unknown>) =>
    post<CodefResult>(`${api}${twoWay ? '/2way' : ''}`, { token, input }),
  keys: (token: string) => post<{ tenantId: string; generation: number; keys: RecipientKey[] }>('keys', { token }),
  submit: (token: string, dataKey: DataKeyBundle, file: { cipher: string; sizeBytes: number; sha256Cipher: string }) =>
    post<{ status: 'submitted' }>('submit', { token, dataKey, file }),
};
