// OpenAPI 스냅샷(back/api/openapi.json, 계약 원천 D-042) → RTK Query 생성물(generated.ts). `pnpm --filter @yuzu/web codegen`.
// 생성물은 손으로 고치지 않는다. CI(verify-front)가 다시 생성해 커밋본과 다르면 실패한다(R47 ⑤, D-053 G4).
// 제외: 공개 서명(/v1/public/*: credentials 'omit' 독립 fetch, features/sign/api.ts)과 refresh(토큰 발급은 reauth를 거치지 않는다, refresh.ts),
// Apple 중계(/v1/auth/oauth/apple/callback: Apple 이 form_post 로 부르는 주소라 웹이 부르지 않는다).
// 훅은 생성하지 않는다: feature가 enhanceEndpoints로 tags·keepUnusedDataFor를 붙인 뒤 훅을 export한다(ARCHITECTURE.md §5).
export default {
  schemaFile: '../../../../../back/api/openapi.json',
  apiFile: './baseApi.ts',
  apiImport: 'baseApi',
  outputFile: './generated.ts',
  exportName: 'generatedApi',
  hooks: false,
  useUnknown: true, // any 대신 unknown(lint no-explicit-any, 자유 형식 meta 등)
  filterEndpoints: (_name, def) =>
    !def.path.startsWith('/v1/public/') &&
    def.path !== '/v1/auth/refresh' &&
    def.path !== '/v1/auth/oauth/apple/callback',
};
