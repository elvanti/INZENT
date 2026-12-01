// 고객 공개 서명 API(TASK-075, 로그인 없음). 토큰은 본문으로만 보낸다(경로·쿼리에 두지 않아 로그에 안 남음).
import { ApiError } from '../../platform/api/client';
import type { DataKeyBundle, RecipientKey } from '../../platform/keystore';

const base = `${import.meta.env.VITE_API_BASE_URL ?? ''}/v1/public/sign`;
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
  roles: string[];
  insuredName: string;
  insurers: string[];
  expiresAt: string;
  remainingAttempts: number;
  verified: boolean;
}
export const signApi = {
  open: (token: string) => post<OpenResult>('open', { token }),
  verify: (token: string, birthDate: string) =>
    post<{ ok: boolean; status: string; remainingAttempts: number }>('verify', { token, birthDate }),
  keys: (token: string) => post<{ tenantId: string; generation: number; keys: RecipientKey[] }>('keys', { token }),
  submit: (
    token: string,
    dataKey: DataKeyBundle,
    signatures: { role: string; signerName: string; previewSha256: string; image: string; sizeBytes: number }[],
  ) => post<{ claimStatus: string; signedRoles: string[] }>('submit', { token, dataKey, signatures }),
};
