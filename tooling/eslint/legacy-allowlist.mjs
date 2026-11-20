// 기존 위반 면제(파일 단위). R11b 시점(2026-11-20)의 위반만 담았다. 새 위반은 여기에 넣지 않고 코드를 고친다.
// 상한: 항목 수가 MAX_ENTRIES 를 넘으면 tooling/eslint/boundaries.test.mjs 가 실패한다. 위반을 고쳐 항목을 지우면 상한도 같이 낮춘다.
// 면제는 그 규칙에 대해서만이다(다른 경계 규칙은 그대로 걸린다).
export const MAX_ENTRIES = 29;

/** 규칙 이름 → 면제 파일(저장소 루트 기준 경로) */
export const LEGACY = {
  // R31~R37(back 모듈 index.ts)·R39(front feature 공개 면) 전까지
  'bozone/a1-public-face': [
    'back/api/src/app.ts',
    'front/web/src/app/routes.tsx',
    'front/web/src/features/auth/useFinishLogin.ts',
    'front/web/src/features/customers/RecordPanels.tsx',
    'front/web/src/features/customers/consents.ts',
    'front/web/src/main.tsx',
    'front/web/src/pages/ClaimDetailPage.tsx',
    'front/web/src/pages/ClaimEditPage.tsx',
    'front/web/src/pages/ClaimsPage.tsx',
    'front/web/src/pages/CoveragePage.tsx',
    'front/web/src/pages/CustomerDetailPage.tsx',
    'front/web/src/pages/CustomerFormPage.tsx',
    'front/web/src/pages/CustomersPage.tsx',
    'front/web/src/pages/ForgotPasswordPage.tsx',
    'front/web/src/pages/InvitePage.tsx',
    'front/web/src/pages/LoginPage.tsx',
    'front/web/src/pages/OrganizationPage.tsx',
    'front/web/src/pages/ResetPasswordPage.tsx',
    'front/web/src/pages/SecurityPage.tsx',
    'front/web/src/pages/SelectTenantPage.tsx',
    'front/web/src/pages/SignPage.tsx',
    'front/web/src/pages/SignupPage.tsx',
  ],
  // R39 전까지
  'bozone/a4-front-layers': ['front/web/src/features/customers/RecordPanels.tsx'],
  // R20b·R21(engines/ 이동, 공개 면 정리) 전까지
  'bozone/a6-engine-imports': [
    'packages/shared/src/claims/history.ts',
    'packages/shared/src/claims/types.ts',
    'packages/shared/src/customers/normalize.ts',
    'packages/shared/src/policies/validate.ts',
    'packages/shared/src/seed/schemas.ts',
    'packages/shared/src/seed/validate.ts',
  ],
};
