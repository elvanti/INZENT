// RTK Query 오류(FetchBaseQueryError·SerializedError)와 흐름(flows)에서 던진 Error를 화면 문구로 바꾼다. UI·React 비의존. (ApiError를 던지는 authApi 쪽은 client.ts의 apiErrorOf)
export interface ErrorView {
  status: number | null;
  code: string;
  message: string;
  /** 서버 오류 본문 */
  body: unknown;
}

const FALLBACK = '요청을 처리하지 못했습니다.';

export function errorOf(e: unknown): ErrorView {
  // 흐름이 던진 사용자용 문구(예: 파일 형식 오류)
  if (e instanceof Error) return { status: null, code: 'client', message: e.message, body: null };
  const x = e as { status?: unknown; data?: unknown } | null;
  if (x && typeof x.status === 'number') {
    const err = (x.data as { error?: { code?: string; message?: string } } | null)?.error;
    if (err?.code) return { status: x.status, code: err.code, message: err.message ?? FALLBACK, body: x.data };
    return {
      status: x.status,
      code: `http_${x.status}`,
      message: `${FALLBACK} 잠시 후 다시 시도해 주세요.`,
      body: x.data ?? null,
    };
  }
  return {
    status: null,
    code: 'network',
    message: '서버에 연결하지 못했습니다. 네트워크를 확인해 주세요.',
    body: null,
  };
}
