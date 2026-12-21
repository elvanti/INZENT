// RTK Query baseQuery(R47): fetchBaseQuery(credentials: 'include', Bearer 주입) + reauth 래퍼.
// 401 → refresh 1회 → 새 토큰으로 1회 재시도. 재시도도 401이면 그대로 오류. refresh는 refresh.ts가 진행 중 호출을 공유해
// 동시 401 N건에도 1회만 나간다. reauth는 access 토큰 만료·무효(서버 코드 'unauthorized', back/api/src/plugins/{auth,tenant}.ts)일
// 때만 하고, 자격 증명·토큰 발급 엔드포인트(NO_REAUTH)는 하지 않는다(틀린 비밀번호·코드의 401이 refresh를 부르지 않게). UI·React 비의존.
// 403 legal_pending(약관 재동의 전, FN-070)이면 /me를 다시 받아 세션에 넣는다 → 라우트 가드가 동의 화면을 띄운다.
import {
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
  type FetchBaseQueryArgs,
} from '@reduxjs/toolkit/query';
import type { Dispatch } from '@reduxjs/toolkit';
import { sameSessionOwner, selectAccessToken, sessionActions, type SessionData } from '../../state/sessionSlice';
import { apiBaseUrl, authApi, refreshSession } from './refresh';

type State = { session: SessionData };

/**
 * reauth 제외 엔드포인트(이름 기준, generated.ts 이름과 같다). 비밀번호·코드·초대 토큰을 검증하거나 access 토큰을 새로 발급하는
 * 호출이다: 401은 자격 증명 오류이고, 토큰은 호출자가 직접 받아 세션에 넣는다(재시도로 토큰을 바꿔치기하지 않는다).
 * /v1/auth/refresh는 생성물에서 아예 뺐다(codegen.config.mjs).
 */
export const NO_REAUTH: ReadonlySet<string> = new Set([
  // /v1/auth/*
  'signup',
  'signupOrg',
  'signupJoin',
  'login',
  'loginMfa',
  'logout',
  'passwordResetRequest',
  'passwordResetConfirm',
  'totpSetup',
  'totpConfirm',
  'totpStepUp',
  'acceptInvitation',
  // 소셜 로그인(0089): 업체 code·state 로 토큰 발급·연동, 목록·해제도 /v1/auth/ 아래라 같이 둔다
  'oauthProviders',
  'oauthStart',
  'oauthLinkStart',
  'oauthLogin',
  'oauthLink',
  'oauthIdentities',
  'oauthUnlink',
  // 기기 분실 선언·취소 메일 링크(토큰 검증)
  'declareKeyLoss',
  'cancelKeyLossByLink',
  // access 토큰 재발급(활성 조직·기기 연결)
  'switchTenant',
  'registerFirstDevice',
  'useDevice',
]);

/**
 * reauth 제외 URL(R47 검토 L3). 엔드포인트 이름이 아니라 요청 경로로도 막는다: feature가 injectEndpoints로 다른 이름의 토큰 발급 호출을
 * 만들어도 빠져나가지 못하게 한다. NO_REAUTH(이름)와 함께 쓴다(어느 쪽이든 해당하면 제외).
 */
export const NO_REAUTH_URL: readonly RegExp[] = [
  /^\/v1\/auth\//, // 로그인·MFA·로그아웃·비밀번호 재설정·TOTP·초대 수락(+ refresh)
  /^\/v1\/me\/active-tenant$/,
  /^\/v1\/devices\/first$/,
  /^\/v1\/devices\/[^/]+\/use$/,
];

/** 요청 경로(쿼리 제외). baseUrl이 붙기 전 값이라 '/v1/...' 형태다 */
const pathOf = (args: string | FetchArgs) =>
  (typeof args === 'string' ? args : args.url).replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;

/** 만료·무효 access 토큰의 401인가(서버 오류 본문 { error: { code } }) */
const isExpiredAccess = (e: FetchBaseQueryError | undefined) =>
  e?.status === 401 && (e.data as { error?: { code?: unknown } } | null)?.error?.code === 'unauthorized';

/** 약관 동의(재동의) 전이라 조직 API가 막혔는가(서버 requireTenant 403 legal_pending, FN-070) */
const isLegalPending = (e: FetchBaseQueryError | undefined) =>
  e?.status === 403 && (e.data as { error?: { code?: unknown } } | null)?.error?.code === 'legal_pending';

// 동시에 여러 요청이 legal_pending을 받아도 /me는 한 번만 다시 받는다
// 진행 중 호출은 그 호출을 시작한 토큰에 묶는다(토큰이 바뀐 뒤의 요청이 옛 토큰의 /me 에 얹혀 건너뛰어지지 않게)
let reloadingMe: { token: string; p: Promise<void> } | null = null;
/** 내 정보를 다시 받아 세션에 넣는다 → me.legalPending이면 라우트 가드가 동의 화면을 띄운다(열린 세션의 재동의). 실패는 무시 */
function reloadMe(dispatch: Dispatch, getState: () => unknown): Promise<void> {
  const current = selectAccessToken(getState() as State);
  if (!current) return Promise.resolve();
  if (reloadingMe?.token === current) return reloadingMe.p;
  const mine = { token: current, p: Promise.resolve() };
  mine.p = (async () => {
    const token = current;
    const me = await authApi.me(token);
    // 그 사이 세션이 끝났거나 토큰이 바뀌었으면 넣지 않는다(뒤늦은 응답이 다른 세션을 덮지 않게)
    if (selectAccessToken(getState() as State) === token)
      dispatch(sessionActions.setSession({ accessToken: token, me }));
  })()
    .catch(() => undefined)
    .finally(() => {
      if (reloadingMe === mine) reloadingMe = null;
    });
  reloadingMe = mine;
  return mine.p;
}

export function createReauthBaseQuery(
  opts: Pick<FetchBaseQueryArgs, 'baseUrl' | 'fetchFn'> = {},
): BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> {
  const raw = fetchBaseQuery({
    baseUrl: opts.baseUrl ?? apiBaseUrl,
    fetchFn: opts.fetchFn,
    credentials: 'include',
    prepareHeaders: (headers, { getState }) => {
      const token = selectAccessToken(getState() as State);
      if (token) headers.set('Authorization', `Bearer ${token}`);
      return headers;
    },
  });
  const withReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (args, api, extra) => {
    const before = (api.getState() as State).session;
    const sent = before.accessToken;
    const res = await raw(args, api, extra);
    // 토큰 없이 보낸 요청(sent === null)은 갱신할 대상이 없다(로그아웃 뒤 남은 질의가 refresh·clear를 부르지 않게)
    if (sent === null || !isExpiredAccess(res.error) || NO_REAUTH.has(api.endpoint)) return res;
    if (NO_REAUTH_URL.some((re) => re.test(pathOf(args)))) return res;
    const current = selectAccessToken(api.getState() as State);
    // 이 요청이 나간 뒤 세션이 끝났으면(로그아웃·refresh 실패) 다시 refresh하지 않는다
    if (current === null) return res;
    // 이 요청이 나간 뒤 다른 요청이 이미 토큰을 바꿨으면 refresh 없이 그 토큰으로 재시도한다(1회용 refresh 중복 방지)
    const token = current !== sent ? current : await refreshSession(api.dispatch);
    // 재시도 시점의 토큰 주체(사용자·활성 조직)가 보낼 때와 다르면 재시도하지 않는다(다른 조직 토큰으로 쓰기가 다시 나가지 않게)
    const now = (api.getState() as State).session;
    if (!sameSessionOwner(before, now)) return res;
    return token ? raw(args, api, extra) : res;
  };
  return async (args, api, extra) => {
    const res = await withReauth(args, api, extra);
    if (isLegalPending(res.error)) await reloadMe(api.dispatch, api.getState);
    return res;
  };
}

export const baseQueryWithReauth = createReauthBaseQuery();
