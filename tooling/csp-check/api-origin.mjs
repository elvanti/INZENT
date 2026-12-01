// {API_ORIGIN} 자리표시자 처리의 단일 원천(D3). check.mjs·nginx-headers.mjs·front/web/vite.config.ts 가 함께 쓴다.
export const API_ORIGIN_PLACEHOLDER = '{API_ORIGIN}';

/** 같은 출처 프록시(D-043)라 자리표시자를 앞 공백까지 지운다 */
export function stripApiOrigin(value) {
  return value.replace(/\s*\{API_ORIGIN\}/g, '');
}
